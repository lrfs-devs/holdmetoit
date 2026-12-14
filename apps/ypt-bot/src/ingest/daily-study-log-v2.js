import { prisma } from "../db/client.js";
import { logger } from "../lib/logger.js";
import {
   clampDailyStudySeconds,
   MAX_CONTINUOUS_SESSION_SECONDS,
   MAX_DAILY_STUDY_SECONDS,
} from "../config/limits.js";
import { getEffectiveSettings } from "../config/settings.js";
import {
   getStudyLogsV2FlagState,
   isUserEnabledForStudyLogsV2,
} from "../config/feature-flags.js";
import {
   defaultV2SessionCache,
   ensureV2CacheHydrated,
} from "./session-cache-v2.js";
import {
   buildChallengeLockFlushWrite,
   evaluateV2MemberTransition,
   normalizeYptSubject,
} from "./session-tracker-v2.js";

function buildPrismaWriteOperation(tx, write) {
   if (write.type === "UPDATE_STATUS_ONLY") {
      return tx.dailyStudyLogV2.updateMany({
         where: {
            participantId: write.participantId,
            logDate: write.logDate,
         },
         data: {
            status: write.status,
            activeSessionStartedAt: null,
         },
      });
   }

   const truncatedSubject = normalizeYptSubject(write.yptSubject);

   return tx.dailyStudyLogV2.upsert({
      where: {
         participantId_logDate: {
            participantId: write.participantId,
            logDate: write.logDate,
         },
      },
      create: {
         participantId: write.participantId,
         logDate: write.logDate,
         dayNumber: write.dayNumber,
         durationSeconds: write.durationSeconds,
         activeSessionStartedAt: write.activeSessionStartedAt,
         lastSessionStartAt: write.lastSessionStartAt,
         lastCapStoppedAt: write.lastCapStoppedAt,
         capStoppedSessionStartAt: write.capStoppedSessionStartAt ?? null,
         creditedThroughAt: write.creditedThroughAt ?? null,
         status: write.status,
         source: "YPT_BOT_V2",
         isOverride: false,
         yptSubject: truncatedSubject,
         lastYptStudyDate: write.lastYptStudyDate ?? null,
         lastYptTodaySeconds: write.lastYptTodaySeconds ?? 0,
         yptDayBaselineDate: write.yptDayBaselineDate ?? null,
         yptDayBaselineSeconds: write.yptDayBaselineSeconds ?? 0,
         sessionStartYptDate: write.sessionStartYptDate ?? null,
         sessionStartYptSeconds: write.sessionStartYptSeconds ?? 0,
         provisionalCreditSeconds: write.provisionalCreditSeconds ?? 0,
         provisionalCreditYptDate: write.provisionalCreditYptDate ?? null,
      },
      update: {
         dayNumber: write.dayNumber,
         durationSeconds: write.durationSeconds,
         activeSessionStartedAt: write.activeSessionStartedAt,
         lastSessionStartAt: write.lastSessionStartAt,
         lastCapStoppedAt: write.lastCapStoppedAt,
         capStoppedSessionStartAt: write.capStoppedSessionStartAt ?? null,
         creditedThroughAt: write.creditedThroughAt ?? null,
         status: write.status,
         yptSubject: truncatedSubject,
         lastYptStudyDate: write.lastYptStudyDate ?? null,
         lastYptTodaySeconds: write.lastYptTodaySeconds ?? 0,
         yptDayBaselineDate: write.yptDayBaselineDate ?? null,
         yptDayBaselineSeconds: write.yptDayBaselineSeconds ?? 0,
         sessionStartYptDate: write.sessionStartYptDate ?? null,
         sessionStartYptSeconds: write.sessionStartYptSeconds ?? 0,
         provisionalCreditSeconds: write.provisionalCreditSeconds ?? 0,
         provisionalCreditYptDate: write.provisionalCreditYptDate ?? null,
      },
   });
}

async function applyTransitionWrites(
   db,
   transition,
   { challenge, nowUtc = new Date() } = {}
) {
   if (!transition.writes || transition.writes.length === 0) {
      return { count: 0, abortedLocked: false };
   }

   const nowMs = new Date(nowUtc).getTime();
   const shouldLockInTx =
      typeof db.$transaction === "function" &&
      (transition.atomicTransaction ||
         Boolean(
            challenge?.id && typeof db.challenge?.findUnique === "function"
         ));

   if (shouldLockInTx) {
      return db.$transaction(async (tx) => {
         if (challenge?.id && typeof tx.$queryRaw === "function") {
            await tx.$queryRaw`SELECT "id" FROM "Challenge" WHERE "id" = ${challenge.id} FOR UPDATE`;
         }
         if (challenge?.id && typeof tx.challenge?.findUnique === "function") {
            const latestChallenge = await tx.challenge.findUnique({
               where: { id: challenge.id },
               select: {
                  id: true,
                  isDeleted: true,
                  endAt: true,
                  resultsLockedAt: true,
               },
            });
            const lockedAtMs = latestChallenge?.resultsLockedAt
               ? new Date(latestChallenge.resultsLockedAt).getTime()
               : null;
            const endAtMs = latestChallenge?.endAt
               ? new Date(latestChallenge.endAt).getTime()
               : null;
            const lockCheckNowMs = Math.max(nowMs, Date.now());
            if (
               latestChallenge &&
               (latestChallenge.isDeleted ||
                  (lockedAtMs != null && lockedAtMs <= lockCheckNowMs) ||
                  (endAtMs != null && endAtMs < nowMs))
            ) {
               return { count: 0, abortedLocked: true };
            }
         }

         for (const write of transition.writes) {
            await buildPrismaWriteOperation(tx, write);
         }
         return { count: transition.writes.length, abortedLocked: false };
      });
   }

   for (const write of transition.writes) {
      await buildPrismaWriteOperation(db, write);
   }
   return { count: transition.writes.length, abortedLocked: false };
}

/**
 * Executes experimental DailyStudyLogV2 ingestion for flagged participants.
 * Only writes to DB on state transitions (START, PAUSE, END, CAP_STOP, DAY_ROLLOVER, SYNC_EXTERNAL).
 * Steady studying and idle/offline ticks perform 0 DB writes.
 */
export async function ingestMembersToDailyStudyLogV2({
   challenge,
   lifecycle,
   participantMap,
   members,
   nowUtc = new Date(),
   settings: providedSettings,
   flagState: providedFlagState,
   cache = defaultV2SessionCache,
   hasPartialGroupFailure = false,
   db = prisma,
   log = logger,
}) {
   const startTime = Date.now();
   const flagState =
      providedFlagState || (await getStudyLogsV2FlagState({ db, log }));

   if (flagState.readFailed) {
      return {
         enabled: false,
         rolloutMode: flagState.rolloutMode,
         evaluatedCount: 0,
         noopCount: 0,
         writesCount: 0,
         failedWritesCount: 0,
         flagReadFailed: true,
         actions: {},
         durationMs: Date.now() - startTime,
      };
   }

   if (!flagState.enabled || flagState.rolloutMode === "DISABLED") {
      let disabledCloseWrites = 0;
      let failedWritesCount = 0;

      if (!cache.disabledCleanConfirmed && db?.dailyStudyLogV2?.findMany) {
         try {
            const nowMs = new Date(nowUtc).getTime();
            const openRows = await db.dailyStudyLogV2.findMany({
               where: {
                  activeSessionStartedAt: { not: null },
                  isOverride: false,
               },
               select: {
                  id: true,
                  participantId: true,
                  logDate: true,
                  dayNumber: true,
                  durationSeconds: true,
                  activeSessionStartedAt: true,
                  lastSessionStartAt: true,
                  lastCapStoppedAt: true,
                  isOverride: true,
                  lastYptStudyDate: true,
                  lastYptTodaySeconds: true,
                  yptDayBaselineDate: true,
                  yptDayBaselineSeconds: true,
                  sessionStartYptDate: true,
                  sessionStartYptSeconds: true,
                  provisionalCreditSeconds: true,
                  provisionalCreditYptDate: true,
                  participant: {
                     select: {
                        challenge: {
                           select: {
                              id: true,
                              title: true,
                              startAt: true,
                              endAt: true,
                              resultsLockedAt: true,
                           },
                        },
                     },
                  },
               },
            });

            if (!openRows || openRows.length === 0) {
               cache.disabledCleanConfirmed = true;
               cache.disabledCutoffByChallengeId?.clear();
            } else {
               const byChallenge = new Map();
               for (const row of openRows) {
                  const rowChallenge = row.participant?.challenge?.id
                     ? row.participant.challenge
                     : challenge?.id
                       ? challenge
                       : null;
                  if (!rowChallenge?.id) continue;
                  let group = byChallenge.get(rowChallenge.id);
                  if (!group) {
                     group = { challenge: rowChallenge, openLogs: [] };
                     byChallenge.set(rowChallenge.id, group);
                  }
                  group.openLogs.push(row);
               }

               // Clear retry state only for challenges the DB confirmed have no open non-override rows
               if (cache.disabledCutoffByChallengeId) {
                  for (const trackedChallengeId of Array.from(
                     cache.disabledCutoffByChallengeId.keys()
                  )) {
                     if (!byChallenge.has(trackedChallengeId)) {
                        cache.disabledCutoffByChallengeId.delete(
                           trackedChallengeId
                        );
                     }
                  }
               }

               for (const { challenge: ch, openLogs } of byChallenge.values()) {
                  const challengeEndMs = ch.endAt
                     ? new Date(ch.endAt).getTime()
                     : nowMs;
                  let cutoffEnd = cache.disabledCutoffByChallengeId?.get(ch.id);
                  if (!cutoffEnd) {
                     cutoffEnd = new Date(Math.min(nowMs, challengeEndMs));
                     cache.disabledCutoffByChallengeId?.set(ch.id, cutoffEnd);
                  }

                  try {
                     disabledCloseWrites +=
                        await flushOpenV2SessionsForChallenge({
                           challenge: { ...ch, endAt: cutoffEnd },
                           settings: providedSettings,
                           preloadedOpenLogs: openLogs,
                           preserveProvisionalCredit: true,
                           cache,
                           db,
                           log,
                        });
                  } catch (cleanupErr) {
                     failedWritesCount++;
                     log.error(
                        "Failed to close pre-existing open DailyStudyLogV2 sessions while disabled:",
                        cleanupErr
                     );
                  }
               }
            }
         } catch (queryErr) {
            failedWritesCount++;
            log.error(
               "Failed to check persisted open DailyStudyLogV2 sessions while disabled:",
               queryErr
            );
         }
      }

      if (typeof cache.clearSessions === "function") {
         cache.clearSessions();
      } else {
         cache.clear();
      }
      return {
         enabled: false,
         rolloutMode: flagState.rolloutMode,
         evaluatedCount: 0,
         noopCount: 0,
         writesCount: disabledCloseWrites,
         failedWritesCount,
         actions:
            disabledCloseWrites > 0
               ? { DISABLED_CLOSE: disabledCloseWrites }
               : {},
         durationMs: Date.now() - startTime,
      };
   }

   cache.disabledCleanConfirmed = false;
   cache.disabledCutoffByChallengeId?.clear();

   if (!challenge || !db?.dailyStudyLogV2) {
      return {
         enabled: true,
         rolloutMode: flagState.rolloutMode,
         evaluatedCount: 0,
         noopCount: 0,
         writesCount: 0,
         actions: {},
         durationMs: Date.now() - startTime,
      };
   }

   // Skip V2 writes on UPCOMING, LOCKED, or EXPIRED challenges before hydration
   const nowMs = new Date(nowUtc).getTime();
   const resolvedLifecycle = lifecycle || challenge.lifecycle;
   const isUpcoming = Boolean(
      resolvedLifecycle?.state === "UPCOMING" ||
      (challenge.startAt && nowMs < new Date(challenge.startAt).getTime())
   );
   if (isUpcoming) {
      if (cache.challengeId === challenge.id) {
         cache.clear();
      }
      return {
         enabled: true,
         rolloutMode: flagState.rolloutMode,
         skippedReason: "CHALLENGE_UPCOMING",
         evaluatedCount: 0,
         noopCount: 0,
         writesCount: 0,
         actions: {},
         durationMs: Date.now() - startTime,
      };
   }

   const isEndedOrLocked = Boolean(
      (challenge.resultsLockedAt != null &&
         new Date(challenge.resultsLockedAt).getTime() <= nowMs) ||
      resolvedLifecycle?.state === "LOCKED" ||
      resolvedLifecycle?.state === "EXPIRED" ||
      (challenge.endAt && new Date(challenge.endAt).getTime() < nowMs)
   );
   if (isEndedOrLocked) {
      if (cache.challengeId === challenge.id) {
         cache.clear();
      }
      return {
         enabled: true,
         rolloutMode: flagState.rolloutMode,
         skippedReason: "CHALLENGE_ENDED_OR_LOCKED",
         evaluatedCount: 0,
         noopCount: 0,
         writesCount: 0,
         actions: {},
         durationMs: Date.now() - startTime,
      };
   }

   const settings = providedSettings || (await getEffectiveSettings({ log }));
   const limits = {
      maxDailyStudySeconds:
         settings.maxDailyStudySeconds ?? MAX_DAILY_STUDY_SECONDS,
      maxContinuousSessionSeconds:
         settings.maxContinuousSessionSeconds ?? MAX_CONTINUOUS_SESSION_SECONDS,
   };

   await ensureV2CacheHydrated({
      cache,
      challenge,
      participantMap,
      nowUtc,
      db,
   });

   let evaluatedCount = 0;
   let noopCount = 0;
   let writesCount = 0;
   let failedWritesCount = 0;
   const actions = {};
   const seenParticipantIds = new Set();
   const pendingWrites = [];

   for (const member of members) {
      const yptId = String(
         member.userId || member.ud || member.id || ""
      ).trim();
      if (!yptId) continue;

      const participant = participantMap.get(yptId);
      if (!participant) continue;

      if (!isUserEnabledForStudyLogsV2(flagState, participant.userId)) {
         cache.delete(participant.participantId);
         continue;
      }

      seenParticipantIds.add(participant.participantId);
      evaluatedCount++;

      const cached = cache.get(participant.participantId);
      const transition = evaluateV2MemberTransition({
         cached,
         participantId: participant.participantId,
         userId: participant.userId,
         member,
         nowUtc,
         challenge,
         limits,
      });

      actions[transition.action] = (actions[transition.action] || 0) + 1;

      if (transition.writes.length === 0) {
         noopCount++;
         cache.set(participant.participantId, transition.nextCache);
         continue;
      }

      pendingWrites.push({
         participantId: participant.participantId,
         transition,
      });
   }

   // Safety check for flagged cached entries missing from YPT response:
   // - Evict anyone removed from TARGETED rollout
   // - If partial group fetch failed, wait for next full poll instead of altering missing members
   // - If a member with an open session genuinely left the group, close cleanly at +0s (NEVER award 4h CAP_STOP!)
   for (const cached of cache.values()) {
      if (cached.challengeId !== challenge.id) continue;

      if (!isUserEnabledForStudyLogsV2(flagState, cached.userId)) {
         cache.delete(cached.participantId);
         continue;
      }

      if (
         hasPartialGroupFailure ||
         seenParticipantIds.has(cached.participantId) ||
         cached.activeSessionStartedAtMs == null ||
         cached.isOverride
      ) {
         continue;
      }

      const preservedProvisionalSeconds = Math.max(
         0,
         Math.floor(Number(cached.provisionalCreditSeconds || 0))
      );
      const preservedProvisionalYptDate =
         preservedProvisionalSeconds > 0
            ? (cached.provisionalCreditYptDate ?? null)
            : null;
      const preservedProvisionalLogDateKey =
         preservedProvisionalSeconds > 0
            ? (cached.provisionalCreditLogDateKey ?? null)
            : null;

      const closedCache = {
         ...cached,
         sessionStartYptDate: null,
         sessionStartYptSeconds: 0,
         provisionalCreditSeconds: preservedProvisionalSeconds,
         provisionalCreditYptDate: preservedProvisionalYptDate,
         provisionalCreditLogDateKey: preservedProvisionalLogDateKey,
         activeSessionStartedAtMs: null,
         capStoppedSessionStartMs: null,
         creditedThroughAtMs: null,
         status: "OFFLINE",
         hasPersistedRow: true,
         yptSubject: null,
      };
      const logDate = new Date(`${cached.logDateKey}T00:00:00.000Z`);
      const closeTransition = {
         action: "MISSING_CLOSE",
         writes: [
            {
               type: "UPSERT",
               participantId: cached.participantId,
               logDate,
               dayNumber: cached.dayNumber,
               durationSeconds: cached.durationSeconds,
               activeSessionStartedAt: null,
               lastSessionStartAt: cached.lastSessionStartMs
                  ? new Date(cached.lastSessionStartMs)
                  : null,
               lastCapStoppedAt: cached.lastCapStoppedAtMs
                  ? new Date(cached.lastCapStoppedAtMs)
                  : null,
               capStoppedSessionStartAt: null,
               creditedThroughAt: null,
               status: "OFFLINE",
               yptSubject: null,
               lastYptStudyDate: closedCache.lastYptStudyDate ?? null,
               lastYptTodaySeconds: closedCache.lastYptTodaySeconds ?? 0,
               yptDayBaselineDate: closedCache.yptDayBaselineDate ?? null,
               yptDayBaselineSeconds: closedCache.yptDayBaselineSeconds ?? 0,
               sessionStartYptDate: null,
               sessionStartYptSeconds: 0,
               provisionalCreditSeconds: preservedProvisionalSeconds,
               provisionalCreditYptDate: preservedProvisionalYptDate,
            },
         ],
         nextCache: closedCache,
      };

      actions.MISSING_CLOSE = (actions.MISSING_CLOSE || 0) + 1;
      pendingWrites.push({
         participantId: cached.participantId,
         transition: closeTransition,
      });
   }

   // Execute state transitions independently so one failure cannot drop cache updates for others.
   const writeResults = await Promise.allSettled(
      pendingWrites.map(async ({ participantId, transition }) => {
         const writeOutcome = await applyTransitionWrites(db, transition, {
            challenge,
            nowUtc,
         });
         return {
            participantId,
            count: writeOutcome.count,
            abortedLocked: writeOutcome.abortedLocked,
            nextCache: transition.nextCache,
         };
      })
   );

   let sawLockedDuringWrite = false;
   for (const settled of writeResults) {
      if (settled.status === "fulfilled") {
         if (settled.value.abortedLocked) {
            sawLockedDuringWrite = true;
            continue;
         }
         writesCount += settled.value.count;
         cache.set(settled.value.participantId, settled.value.nextCache);
      } else {
         failedWritesCount++;
         log.error("DailyStudyLogV2 transition write failed:", settled.reason);
      }
   }
   if (sawLockedDuringWrite && cache.challengeId === challenge.id) {
      cache.clear();
   }

   const durationMs = Date.now() - startTime;
   if (writesCount > 0 || failedWritesCount > 0) {
      log.info("DailyStudyLogV2 shadow ingest complete", {
         challengeId: challenge.id,
         rolloutMode: flagState.rolloutMode,
         evaluatedCount,
         noopCount,
         writesCount,
         failedWritesCount,
         actions,
         durationMs,
      });
   }

   return {
      enabled: true,
      rolloutMode: flagState.rolloutMode,
      evaluatedCount,
      noopCount,
      writesCount,
      failedWritesCount,
      actions,
      durationMs,
   };
}

/**
 * Forces closure of any open DailyStudyLogV2 sessions at challenge cutoff (strictly <= challenge.endAt, zero grace).
 * Intentionally runs regardless of whether study_logs_v2 was subsequently disabled so pre-existing
 * open sessions never remain dangling.
 */
export async function flushOpenV2SessionsForChallenge({
   challenge,
   settings: providedSettings,
   preloadedOpenLogs = null,
   preserveProvisionalCredit = false,
   stats = null,
   cache = defaultV2SessionCache,
   db = prisma,
   log = logger,
}) {
   if (!challenge?.id || !db?.dailyStudyLogV2?.findMany) {
      return 0;
   }

   const openLogs =
      preloadedOpenLogs ??
      (await db.dailyStudyLogV2.findMany({
         where: {
            activeSessionStartedAt: { not: null },
            isOverride: false,
            participant: { challengeId: challenge.id },
         },
         select: {
            id: true,
            participantId: true,
            logDate: true,
            dayNumber: true,
            durationSeconds: true,
            activeSessionStartedAt: true,
            lastSessionStartAt: true,
            lastCapStoppedAt: true,
            isOverride: true,
            lastYptStudyDate: true,
            lastYptTodaySeconds: true,
            yptDayBaselineDate: true,
            yptDayBaselineSeconds: true,
            sessionStartYptDate: true,
            sessionStartYptSeconds: true,
            provisionalCreditSeconds: true,
            provisionalCreditYptDate: true,
         },
      }));

   if (!openLogs || openLogs.length === 0) {
      return 0;
   }

   const settings = providedSettings || (await getEffectiveSettings({ log }));
   const limits = {
      maxDailyStudySeconds:
         settings.maxDailyStudySeconds ?? MAX_DAILY_STUDY_SECONDS,
      maxContinuousSessionSeconds:
         settings.maxContinuousSessionSeconds ?? MAX_CONTINUOUS_SESSION_SECONDS,
   };

   let flushedCount = 0;
   let errorCount = 0;
   let lastError = null;
   for (const openLog of openLogs) {
      if (openLog.isOverride) {
         continue;
      }
      try {
         const updatePayload = buildChallengeLockFlushWrite({
            openLog,
            challenge,
            limits,
         });

         const addedPrimary = Math.max(
            0,
            updatePayload.durationSeconds - (openLog.durationSeconds || 0)
         );
         const addedOverflow = (updatePayload.overflowWrites || []).reduce(
            (sum, ov) => sum + Math.max(0, Number(ov.addedSeconds || 0)),
            0
         );
         const totalCreditedOnClose = addedPrimary + addedOverflow;
         const sessionYptDate =
            openLog.sessionStartYptDate ??
            openLog.lastYptStudyDate ??
            openLog.provisionalCreditYptDate ??
            null;
         let nextProvisionalSeconds = 0;
         let nextProvisionalYptDate = null;
         if (preserveProvisionalCredit && sessionYptDate) {
            const priorProvisional =
               openLog.provisionalCreditYptDate === sessionYptDate
                  ? Math.max(
                       0,
                       Math.floor(Number(openLog.provisionalCreditSeconds || 0))
                    )
                  : 0;
            const alreadyReflected =
               openLog.sessionStartYptDate === sessionYptDate &&
               openLog.lastYptStudyDate === sessionYptDate
                  ? Math.max(
                       0,
                       Number(openLog.lastYptTodaySeconds || 0) -
                          Number(openLog.sessionStartYptSeconds || 0)
                    )
                  : 0;
            nextProvisionalSeconds = Math.max(
               0,
               priorProvisional +
                  Math.max(0, totalCreditedOnClose - alreadyReflected)
            );
            nextProvisionalYptDate =
               nextProvisionalSeconds > 0 ? sessionYptDate : null;
         }

         const activeStartMs = new Date(
            openLog.activeSessionStartedAt
         ).getTime();
         const continuousAnchorMs = openLog.lastSessionStartAt
            ? new Date(openLog.lastSessionStartAt).getTime()
            : activeStartMs;
         const endMs = new Date(challenge.endAt).getTime();
         const maxContMs =
            limits.maxContinuousSessionSeconds > 0
               ? limits.maxContinuousSessionSeconds * 1000
               : Infinity;
         const creditedThroughAt = preserveProvisionalCredit
            ? new Date(
                 Math.max(
                    activeStartMs,
                    Math.min(endMs, continuousAnchorMs + maxContMs)
                 )
              )
            : null;

         let finalCacheDuration = updatePayload.durationSeconds;
         let finalCacheStatus = updatePayload.status;
         let finalCacheCapStoppedAt = updatePayload.lastCapStoppedAt;
         let finalCacheCapStoppedSessionStartAt =
            updatePayload.capStoppedSessionStartAt ?? null;
         let finalCacheDayNumber = updatePayload.dayNumber;
         let finalCacheLogDateKey = new Date(updatePayload.logDate)
            .toISOString()
            .slice(0, 10);

         if (
            !updatePayload.overflowWrites ||
            updatePayload.overflowWrites.length === 0
         ) {
            await db.dailyStudyLogV2.update({
               where: { id: openLog.id },
               data: {
                  durationSeconds: updatePayload.durationSeconds,
                  activeSessionStartedAt: null,
                  lastCapStoppedAt: updatePayload.lastCapStoppedAt,
                  capStoppedSessionStartAt:
                     updatePayload.capStoppedSessionStartAt ?? null,
                  creditedThroughAt,
                  sessionStartYptDate: null,
                  sessionStartYptSeconds: 0,
                  provisionalCreditSeconds: nextProvisionalSeconds,
                  provisionalCreditYptDate: nextProvisionalYptDate,
                  status: updatePayload.status,
               },
            });
         } else {
            const execSplitFlush = async (tx) => {
               const claim = await tx.dailyStudyLogV2.updateMany({
                  where: {
                     id: openLog.id,
                     activeSessionStartedAt: { not: null },
                     isOverride: false,
                  },
                  data: {
                     durationSeconds: updatePayload.durationSeconds,
                     activeSessionStartedAt: null,
                     lastCapStoppedAt: updatePayload.lastCapStoppedAt,
                     capStoppedSessionStartAt: null,
                     creditedThroughAt: null,
                     sessionStartYptDate: null,
                     sessionStartYptSeconds: 0,
                     provisionalCreditSeconds: 0,
                     provisionalCreditYptDate: null,
                     status: updatePayload.status,
                  },
               });
               if (claim.count !== 1) {
                  return false;
               }

               const overflowCount = updatePayload.overflowWrites.length;
               for (let idx = 0; idx < overflowCount; idx++) {
                  const ov = updatePayload.overflowWrites[idx];
                  const isLastOverflow = idx === overflowCount - 1;
                  const existing = await tx.dailyStudyLogV2.findUnique({
                     where: {
                        participantId_logDate: {
                           participantId: ov.participantId,
                           logDate: ov.logDate,
                        },
                     },
                     select: {
                        id: true,
                        durationSeconds: true,
                        isOverride: true,
                        lastYptStudyDate: true,
                        lastYptTodaySeconds: true,
                        yptDayBaselineDate: true,
                        yptDayBaselineSeconds: true,
                     },
                  });

                  if (existing?.isOverride) {
                     await tx.dailyStudyLogV2.update({
                        where: { id: existing.id },
                        data: {
                           activeSessionStartedAt: null,
                        },
                     });
                     finalCacheDuration = existing.durationSeconds;
                     finalCacheStatus = ov.status;
                     finalCacheCapStoppedAt = ov.lastCapStoppedAt;
                     finalCacheCapStoppedSessionStartAt =
                        ov.capStoppedSessionStartAt ?? null;
                     finalCacheDayNumber = ov.dayNumber;
                     finalCacheLogDateKey = new Date(ov.logDate)
                        .toISOString()
                        .slice(0, 10);
                     continue;
                  }

                  const nextTotal = clampDailyStudySeconds(
                     (existing?.durationSeconds || 0) + ov.addedSeconds,
                     limits.maxDailyStudySeconds
                  );

                  const overflowProvisionalFields =
                     preserveProvisionalCredit && isLastOverflow
                        ? {
                             lastYptStudyDate:
                                existing?.lastYptStudyDate ??
                                openLog.lastYptStudyDate ??
                                null,
                             lastYptTodaySeconds:
                                existing?.lastYptTodaySeconds ??
                                openLog.lastYptTodaySeconds ??
                                0,
                             yptDayBaselineDate:
                                existing?.yptDayBaselineDate ??
                                openLog.yptDayBaselineDate ??
                                null,
                             yptDayBaselineSeconds:
                                existing?.yptDayBaselineSeconds ??
                                openLog.yptDayBaselineSeconds ??
                                0,
                             creditedThroughAt,
                             sessionStartYptDate: null,
                             sessionStartYptSeconds: 0,
                             provisionalCreditSeconds: nextProvisionalSeconds,
                             provisionalCreditYptDate: nextProvisionalYptDate,
                          }
                        : { creditedThroughAt: null };

                  await tx.dailyStudyLogV2.upsert({
                     where: {
                        participantId_logDate: {
                           participantId: ov.participantId,
                           logDate: ov.logDate,
                        },
                     },
                     create: {
                        participantId: ov.participantId,
                        logDate: ov.logDate,
                        dayNumber: ov.dayNumber,
                        durationSeconds: nextTotal,
                        activeSessionStartedAt: null,
                        lastSessionStartAt: ov.lastSessionStartAt,
                        lastCapStoppedAt: ov.lastCapStoppedAt,
                        capStoppedSessionStartAt:
                           ov.capStoppedSessionStartAt ?? null,
                        status: ov.status,
                        source: "YPT_BOT_V2",
                        isOverride: false,
                        ...overflowProvisionalFields,
                     },
                     update: {
                        dayNumber: ov.dayNumber,
                        durationSeconds: nextTotal,
                        activeSessionStartedAt: null,
                        lastSessionStartAt: ov.lastSessionStartAt,
                        lastCapStoppedAt: ov.lastCapStoppedAt,
                        capStoppedSessionStartAt:
                           ov.capStoppedSessionStartAt ?? null,
                        status: ov.status,
                        ...overflowProvisionalFields,
                     },
                  });

                  finalCacheDuration = nextTotal;
                  finalCacheStatus = ov.status;
                  finalCacheCapStoppedAt = ov.lastCapStoppedAt;
                  finalCacheCapStoppedSessionStartAt =
                     ov.capStoppedSessionStartAt ?? null;
                  finalCacheDayNumber = ov.dayNumber;
                  finalCacheLogDateKey = new Date(ov.logDate)
                     .toISOString()
                     .slice(0, 10);
               }
               return true;
            };

            const claimed =
               typeof db.$transaction === "function"
                  ? await db.$transaction(execSplitFlush)
                  : await execSplitFlush(db);
            if (!claimed) {
               continue;
            }
         }

         const cached = cache.get(openLog.participantId);
         if (cached && cached.challengeId === challenge.id) {
            const capAnchor = finalCacheCapStoppedSessionStartAt
               ? finalCacheCapStoppedSessionStartAt.getTime()
               : (cached.lastSessionStartMs ??
                 cached.activeSessionStartedAtMs ??
                 null);
            cache.set(openLog.participantId, {
               ...cached,
               dayNumber: finalCacheDayNumber,
               logDateKey: finalCacheLogDateKey,
               durationSeconds: finalCacheDuration,
               activeSessionStartedAtMs: null,
               lastCapStoppedAtMs: finalCacheCapStoppedAt
                  ? finalCacheCapStoppedAt.getTime()
                  : cached.lastCapStoppedAtMs,
               capStoppedSessionStartMs:
                  finalCacheStatus === "CAP_STOPPED" ? capAnchor : null,
               creditedThroughAtMs: creditedThroughAt
                  ? creditedThroughAt.getTime()
                  : null,
               status: finalCacheStatus,
               sessionStartYptDate: null,
               sessionStartYptSeconds: 0,
               provisionalCreditSeconds: nextProvisionalSeconds,
               provisionalCreditYptDate: nextProvisionalYptDate,
               provisionalCreditLogDateKey:
                  nextProvisionalSeconds > 0 ? finalCacheLogDateKey : null,
            });
         }

         flushedCount++;
         if (stats) {
            stats.flushedCount = (stats.flushedCount || 0) + 1;
         }
      } catch (rowErr) {
         errorCount++;
         lastError = rowErr;
         if (stats) {
            stats.errorCount = (stats.errorCount || 0) + 1;
         }
         log.error("Failed to flush open DailyStudyLogV2 row:", {
            challengeId: challenge.id,
            logId: openLog.id,
            error: rowErr?.message || String(rowErr),
         });
      }
   }

   if (flushedCount > 0) {
      log.info("Flushed open DailyStudyLogV2 sessions on challenge lock.", {
         challengeId: challenge.id,
         flushedCount,
      });
   }

   if (errorCount > 0 && !stats && lastError) {
      lastError.flushedCount = flushedCount;
      lastError.errorCount = errorCount;
      throw lastError;
   }

   return flushedCount;
}

/**
 * Independent pending-cutoff sweep for any locked challenge (bot auto-lock retries or host manual locks)
 * still holding open non-override DailyStudyLogV2 rows. Strictly enforces challenge.endAt cutoff (zero grace)
 * without re-running V1 reconciliation.
 */
export async function flushOpenV2SessionsForLockedChallenges({
   nowUtc = new Date(),
   settings: providedSettings,
   stats = null,
   cache = defaultV2SessionCache,
   db = prisma,
   log = logger,
} = {}) {
   if (!db?.dailyStudyLogV2?.findMany) {
      return 0;
   }

   const now = new Date(nowUtc);
   const openRows = await db.dailyStudyLogV2.findMany({
      where: {
         activeSessionStartedAt: { not: null },
         isOverride: false,
         participant: {
            challenge: {
               isDeleted: false,
               resultsLockedAt: { lte: now },
            },
         },
      },
      select: {
         id: true,
         participantId: true,
         logDate: true,
         dayNumber: true,
         durationSeconds: true,
         activeSessionStartedAt: true,
         lastSessionStartAt: true,
         lastCapStoppedAt: true,
         isOverride: true,
         participant: {
            select: {
               challenge: {
                  select: {
                     id: true,
                     title: true,
                     startAt: true,
                     endAt: true,
                     resultsLockedAt: true,
                  },
               },
            },
         },
      },
   });

   if (!openRows || openRows.length === 0) {
      return 0;
   }

   const byChallenge = new Map();
   for (const row of openRows) {
      const ch = row.participant?.challenge;
      if (!ch?.id) continue;
      let group = byChallenge.get(ch.id);
      if (!group) {
         group = { challenge: ch, openLogs: [] };
         byChallenge.set(ch.id, group);
      }
      group.openLogs.push(row);
   }

   if (byChallenge.size === 0) {
      return 0;
   }

   const settings = providedSettings || (await getEffectiveSettings({ log }));
   let totalFlushed = 0;
   let totalErrors = 0;
   let lastError = null;
   for (const { challenge, openLogs } of byChallenge.values()) {
      const challengeStats = { flushedCount: 0, errorCount: 0 };
      try {
         await flushOpenV2SessionsForChallenge({
            challenge,
            settings,
            preloadedOpenLogs: openLogs,
            stats: challengeStats,
            cache,
            db,
            log,
         });
      } catch (challengeErr) {
         challengeStats.errorCount = Math.max(1, challengeStats.errorCount);
         lastError = challengeErr;
         log.error(
            "Failed to flush open DailyStudyLogV2 sessions during locked-challenge sweep:",
            {
               challengeId: challenge.id,
               error: challengeErr?.message || String(challengeErr),
            }
         );
      }
      totalFlushed += challengeStats.flushedCount;
      totalErrors += challengeStats.errorCount;
      if (stats) {
         stats.flushedCount =
            (stats.flushedCount || 0) + challengeStats.flushedCount;
         stats.errorCount = (stats.errorCount || 0) + challengeStats.errorCount;
      }
   }

   if (totalErrors > 0 && !stats) {
      const sweepErr =
         lastError ||
         new Error(`Locked V2 sweep recorded ${totalErrors} error(s)`);
      sweepErr.flushedCount = totalFlushed;
      sweepErr.errorCount = totalErrors;
      throw sweepErr;
   }

   return totalFlushed;
}

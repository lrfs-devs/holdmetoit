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
            if (
               latestChallenge &&
               (latestChallenge.isDeleted ||
                  (lockedAtMs != null && lockedAtMs <= nowMs) ||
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

   if (!flagState.enabled || flagState.rolloutMode === "DISABLED") {
      let disabledCloseWrites = 0;
      let failedWritesCount = 0;
      const openCachedEntries = challenge?.id
         ? cache
              .values()
              .filter(
                 (c) =>
                    c.challengeId === challenge.id &&
                    c.activeSessionStartedAtMs != null &&
                    !c.isOverride
              )
         : [];

      if (
         openCachedEntries.length > 0 &&
         challenge?.id &&
         db?.dailyStudyLogV2?.findMany
      ) {
         try {
            const nowMs = new Date(nowUtc).getTime();
            const challengeEndMs = challenge.endAt
               ? new Date(challenge.endAt).getTime()
               : nowMs;
            const cutoffEnd = new Date(Math.min(nowMs, challengeEndMs));
            disabledCloseWrites = await flushOpenV2SessionsForChallenge({
               challenge: { ...challenge, endAt: cutoffEnd },
               settings: providedSettings,
               cache,
               db,
               log,
            });
         } catch (cleanupErr) {
            failedWritesCount = 1;
            log.error(
               "Failed to close pre-existing open DailyStudyLogV2 sessions while disabled:",
               cleanupErr
            );
         }
      }

      cache.clear();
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

      const closedCache = {
         ...cached,
         sessionStartYptDate: null,
         sessionStartYptSeconds: 0,
         provisionalCreditSeconds: 0,
         provisionalCreditYptDate: null,
         provisionalCreditLogDateKey: null,
         activeSessionStartedAtMs: null,
         capStoppedSessionStartMs: null,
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
               status: "OFFLINE",
               yptSubject: null,
               lastYptStudyDate: closedCache.lastYptStudyDate ?? null,
               lastYptTodaySeconds: closedCache.lastYptTodaySeconds ?? 0,
               yptDayBaselineDate: closedCache.yptDayBaselineDate ?? null,
               yptDayBaselineSeconds: closedCache.yptDayBaselineSeconds ?? 0,
               sessionStartYptDate: null,
               sessionStartYptSeconds: 0,
               provisionalCreditSeconds: 0,
               provisionalCreditYptDate: null,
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
   for (const openLog of openLogs) {
      if (openLog.isOverride) {
         continue;
      }
      const updatePayload = buildChallengeLockFlushWrite({
         openLog,
         challenge,
         limits,
      });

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
               provisionalCreditSeconds: 0,
               provisionalCreditYptDate: null,
               status: updatePayload.status,
            },
         });
      } else {
         const execSplitFlush = async (tx) => {
            await tx.dailyStudyLogV2.update({
               where: { id: openLog.id },
               data: {
                  durationSeconds: updatePayload.durationSeconds,
                  activeSessionStartedAt: null,
                  lastCapStoppedAt: updatePayload.lastCapStoppedAt,
                  capStoppedSessionStartAt: null,
                  provisionalCreditSeconds: 0,
                  provisionalCreditYptDate: null,
                  status: updatePayload.status,
               },
            });

            for (const ov of updatePayload.overflowWrites) {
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
         };

         if (typeof db.$transaction === "function") {
            await db.$transaction(execSplitFlush);
         } else {
            await execSplitFlush(db);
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
            status: finalCacheStatus,
            sessionStartYptDate: null,
            sessionStartYptSeconds: 0,
            provisionalCreditSeconds: 0,
            provisionalCreditYptDate: null,
            provisionalCreditLogDateKey: null,
         });
      }

      flushedCount++;
   }

   if (flushedCount > 0) {
      log.info("Flushed open DailyStudyLogV2 sessions on challenge lock.", {
         challengeId: challenge.id,
         flushedCount,
      });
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
   for (const { challenge, openLogs } of byChallenge.values()) {
      totalFlushed += await flushOpenV2SessionsForChallenge({
         challenge,
         settings,
         preloadedOpenLogs: openLogs,
         cache,
         db,
         log,
      });
   }

   return totalFlushed;
}

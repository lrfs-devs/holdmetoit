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
      },
      update: {
         dayNumber: write.dayNumber,
         durationSeconds: write.durationSeconds,
         activeSessionStartedAt: write.activeSessionStartedAt,
         lastSessionStartAt: write.lastSessionStartAt,
         lastCapStoppedAt: write.lastCapStoppedAt,
         status: write.status,
         yptSubject: truncatedSubject,
         lastYptStudyDate: write.lastYptStudyDate ?? null,
         lastYptTodaySeconds: write.lastYptTodaySeconds ?? 0,
         yptDayBaselineDate: write.yptDayBaselineDate ?? null,
         yptDayBaselineSeconds: write.yptDayBaselineSeconds ?? 0,
         sessionStartYptDate: write.sessionStartYptDate ?? null,
         sessionStartYptSeconds: write.sessionStartYptSeconds ?? 0,
      },
   });
}

async function applyTransitionWrites(db, transition) {
   if (!transition.writes || transition.writes.length === 0) {
      return 0;
   }

   if (transition.atomicTransaction && typeof db.$transaction === "function") {
      await db.$transaction(async (tx) => {
         for (const write of transition.writes) {
            await buildPrismaWriteOperation(tx, write);
         }
      });
      return transition.writes.length;
   }

   for (const write of transition.writes) {
      await buildPrismaWriteOperation(db, write);
   }
   return transition.writes.length;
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
      cache.clear();
      return {
         enabled: false,
         rolloutMode: flagState.rolloutMode,
         evaluatedCount: 0,
         noopCount: 0,
         writesCount: 0,
         actions: {},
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

   // Skip V2 writes on LOCKED or EXPIRED challenges (post-lock fallback telemetry belongs only to active windows)
   const nowMs = new Date(nowUtc).getTime();
   const resolvedLifecycle = lifecycle || challenge.lifecycle;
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
               status: "OFFLINE",
               yptSubject: null,
               lastYptStudyDate: closedCache.lastYptStudyDate ?? null,
               lastYptTodaySeconds: closedCache.lastYptTodaySeconds ?? 0,
               yptDayBaselineDate: closedCache.yptDayBaselineDate ?? null,
               yptDayBaselineSeconds: closedCache.yptDayBaselineSeconds ?? 0,
               sessionStartYptDate: null,
               sessionStartYptSeconds: 0,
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
         const count = await applyTransitionWrites(db, transition);
         return { participantId, count, nextCache: transition.nextCache };
      })
   );

   for (const settled of writeResults) {
      if (settled.status === "fulfilled") {
         writesCount += settled.value.count;
         cache.set(settled.value.participantId, settled.value.nextCache);
      } else {
         failedWritesCount++;
         log.error("DailyStudyLogV2 transition write failed:", settled.reason);
      }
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
 * Flushes any open DailyStudyLogV2 sessions when a challenge is auto-locked.
 */
export async function flushOpenV2SessionsForChallenge({
   challenge,
   settings: providedSettings,
   flagState: providedFlagState,
   cache = defaultV2SessionCache,
   db = prisma,
   log = logger,
}) {
   if (!challenge?.id || !db?.dailyStudyLogV2?.findMany) {
      return 0;
   }

   if (providedFlagState || db?.featureFlag?.findUnique) {
      const flagState =
         providedFlagState || (await getStudyLogsV2FlagState({ db, log }));
      if (!flagState.enabled || flagState.rolloutMode === "DISABLED") {
         return 0;
      }
   }

   const openLogs = await db.dailyStudyLogV2.findMany({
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
   });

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
                     status: ov.status,
                  },
               });

               finalCacheDuration = nextTotal;
               finalCacheStatus = ov.status;
               finalCacheCapStoppedAt = ov.lastCapStoppedAt;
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
         const capAnchor =
            cached.lastSessionStartMs ??
            cached.activeSessionStartedAtMs ??
            null;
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

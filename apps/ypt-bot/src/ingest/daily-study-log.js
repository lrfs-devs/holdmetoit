import { prisma } from "../db/client.js";
import {
   clampDailyStudySeconds,
   cappedLiveStudyMs,
   MAX_DAILY_STUDY_SECONDS,
   MAX_CONTINUOUS_SESSION_MS,
} from "../config/limits.js";
import { getEffectiveSettings } from "../config/settings.js";
import {
   getActiveChallenge,
   getParticipantMap,
   getChallengeLifecycle,
   lockExpiredChallengesAfterGrace,
} from "../db/challenge-repository.js";
import { logger } from "../lib/logger.js";
import {
   computeChallengeDayLogDate,
   deriveStudyStatus,
} from "./date-buckets.js";
import { ingestMembersToDailyStudyLogV2 } from "./daily-study-log-v2.js";

/**
 * Ingests scraped YPT members into DailyStudyLog (canonical shared table)
 * for the currently active challenge in UTC time.
 *
 * Performance Optimized: Pre-fetches existing daily logs in a single query
 * and performs concurrent upserts to eliminate N+1 latency.
 *
 * @param {string|number} groupId
 * @param {Array<object>} members
 * @param {Date} [nowUtc=new Date()]
 * @param {import('winston').Logger} [log=logger]
 * @returns {Promise<object>}
 */
export async function ingestGroupMembersToDailyStudyLogs(
   groupId,
   members,
   nowUtc = new Date(),
   log = logger,
   options = {}
) {
   const startTime = Date.now();
   const settings = options.settings || (await getEffectiveSettings({ log }));
   const maxDailyStudySeconds =
      settings.maxDailyStudySeconds ?? MAX_DAILY_STUDY_SECONDS;
   const maxContinuousSessionMs =
      settings.maxContinuousSessionSeconds != null
         ? settings.maxContinuousSessionSeconds * 1000
         : MAX_CONTINUOUS_SESSION_MS;

   // 0. Auto-lock any challenges whose end time has passed (challenge ended)
   const v2SweepStats = {
      flushedCount: 0,
      errorCount: 0,
      lockFlushFlushedCount: 0,
      lockFlushErrorCount: 0,
   };
   const lockedChallenges = await lockExpiredChallengesAfterGrace(nowUtc, log, {
      settings,
      v2SweepStats,
   });

   // 1. Resolve the anchor challenge in UTC. The cron is challenge-window independent:
   //    locked/ended challenges still anchor telemetry via fallback. No challenge at all
   //    means there is no participant to key rows to, so fail loudly.
   const challenge = await getActiveChallenge(nowUtc, {
      allowFallback: true,
      skipAutoLock: true,
      settings,
   });
   if (!challenge) {
      throw new Error("No challenge available to anchor study telemetry");
   }

   const lifecycle =
      challenge.lifecycle || getChallengeLifecycle(challenge, nowUtc);

   // Challenge-anchored day bucket (derived from challenge start in UTC)
   const logDate = computeChallengeDayLogDate(nowUtc, challenge.startAt);

   // 2. Resolve in-memory participant lookup table (yptId -> participantId)
   const participantMap = await getParticipantMap(challenge.id);

   // 3. Pre-fetch existing logs for today in a single query to eliminate N+1 roundtrips
   const participantIds = Array.from(participantMap.values()).map(
      (p) => p.participantId
   );
   const existingRecords = await prisma.dailyStudyLog.findMany({
      where: {
         logDate,
         participantId: { in: participantIds },
      },
      select: {
         id: true,
         participantId: true,
         durationSeconds: true,
         status: true,
         isOverride: true,
      },
   });
   const existingMap = new Map(
      existingRecords.map((r) => [r.participantId, r])
   );

   const targetLogDateStr = logDate.toISOString().slice(0, 10);

   let matchedCount = 0;
   let unlinkedCount = 0;
   let skippedOverrides = 0;
   let protectedRollovers = 0;
   let protectedZeroDrops = 0;
   let cappedCount = 0;
   let sessionCappedCount = 0;
   let upsertedCount = 0;
   let v1ChangedCount = 0;

   const upsertOperations = [];

   for (const member of members) {
      const yptId = String(
         member.userId || member.ud || member.id || ""
      ).trim();
      if (!yptId) continue;

      const participant = participantMap.get(yptId);

      // If member has not linked their YPT ID to a participant in this challenge
      if (!participant) {
         unlinkedCount++;
         continue;
      }

      matchedCount++;

      const existing = existingMap.get(participant.participantId);

      // Calculate real-time integer seconds. Continuous sessions capped before daily clamp.
      const cappedLiveMs = cappedLiveStudyMs(
         member.todayStudyMs,
         member.sessionElapsedMs,
         maxContinuousSessionMs
      );
      const studyMs = Math.max(
         cappedLiveMs,
         Number(member.todayStudyMs || 0),
         Number(member.studyMs || 0)
      );
      const rawSeconds = Math.floor(studyMs / 1000);
      const durationSeconds = clampDailyStudySeconds(
         rawSeconds,
         maxDailyStudySeconds
      );
      if (rawSeconds > maxDailyStudySeconds) cappedCount++;
      if (Number(member.sessionElapsedMs || 0) > maxContinuousSessionMs)
         sessionCappedCount++;
      const status = deriveStudyStatus(member);

      // 4. Admin Override Safety (Law L5)
      // Check if an existing row has isOverride: true. If so, do not overwrite durationSeconds.

      if (existing?.isOverride) {
         skippedOverrides++;
         if (existing.status !== status) {
            v1ChangedCount++;
         }
         // Still update live status without touching durationSeconds
         upsertOperations.push(
            prisma.dailyStudyLog.update({
               where: { id: existing.id },
               data: { status },
            })
         );
         continue;
      }

      // 5. Zero-Drop & Rollover Glitch Guard
      // - If YPT has already rolled over to a future day (member.studyDate > targetLogDateStr),
      //   incoming telemetry belongs to tomorrow; preserve today's completed study duration.
      // - If incoming duration is 0 but existing record has durationSeconds > 0, preserve existing duration.
      const isFutureYptDate = Boolean(
         member.studyDate && member.studyDate > targetLogDateStr
      );
      const isZeroDrop = Boolean(
         durationSeconds === 0 && existing && existing.durationSeconds > 0
      );

      let finalDurationSeconds = durationSeconds;
      if (isFutureYptDate && existing) {
         finalDurationSeconds = existing.durationSeconds;
         protectedRollovers++;
      } else if (isZeroDrop) {
         finalDurationSeconds = existing.durationSeconds;
         protectedZeroDrops++;
      }

      if (
         !existing ||
         existing.durationSeconds !== finalDurationSeconds ||
         existing.status !== status
      ) {
         v1ChangedCount++;
      }

      // 6. Upsert DailyStudyLog
      upsertOperations.push(
         prisma.dailyStudyLog.upsert({
            where: {
               participantId_logDate: {
                  participantId: participant.participantId,
                  logDate,
               },
            },
            create: {
               participantId: participant.participantId,
               logDate,
               durationSeconds: finalDurationSeconds,
               status,
               source: "YPT_BOT",
               isOverride: false,
            },
            update: {
               durationSeconds: finalDurationSeconds,
               status,
            },
         })
      );

      upsertedCount++;
   }

   // Execute all V1 upserts concurrently
   await Promise.all(upsertOperations);

   // Execute experimental DailyStudyLogV2 shadow ingest if study_logs_v2 flag is active.
   // Isolated via try/catch so a V2 error can never abort V1 ingestion.
   let v2Result;
   try {
      v2Result = await ingestMembersToDailyStudyLogV2({
         challenge,
         lifecycle,
         participantMap,
         members,
         nowUtc,
         settings,
         flagState: options.v2FlagState,
         cache: options.v2Cache,
         hasPartialGroupFailure: Boolean(options.hasPartialGroupFailure),
         log,
      });
   } catch (v2Error) {
      log.error(
         "DailyStudyLogV2 shadow ingest failed (V1 unaffected):",
         v2Error
      );
      v2Result = {
         enabled: true,
         rolloutMode: options.v2FlagState?.rolloutMode || "UNKNOWN",
         evaluatedCount: 0,
         noopCount: 0,
         writesCount: 0,
         actions: {},
         v2Failed: true,
         durationMs: 0,
      };
   }

   const lockedChallengesCount = lockedChallenges?.length ?? 0;
   const v2SweepFlushedCount = Number(v2SweepStats.flushedCount || 0);
   const v2SweepErrorCount = Number(v2SweepStats.errorCount || 0);
   const v2LockFlushFlushedCount = Number(
      v2SweepStats.lockFlushFlushedCount || 0
   );
   const v2LockFlushErrorCount = Number(v2SweepStats.lockFlushErrorCount || 0);
   const v2Failed = Boolean(v2Result?.v2Failed);
   const v2FlagReadFailed = Boolean(v2Result?.flagReadFailed);
   const v2FailedWritesCount = Number(v2Result?.failedWritesCount || 0);
   const hasPartialGroupFailure = Boolean(options.hasPartialGroupFailure);
   const hasErrors = Boolean(
      v2Failed ||
      v2FlagReadFailed ||
      v2FailedWritesCount > 0 ||
      v2SweepErrorCount > 0 ||
      v2LockFlushErrorCount > 0 ||
      hasPartialGroupFailure
   );
   const errorReasons = [];
   if (v2Failed) errorReasons.push("v2_ingest_failed");
   if (v2FlagReadFailed) errorReasons.push("v2_flag_read_failed");
   if (v2FailedWritesCount > 0) {
      errorReasons.push(`v2_write_failures:${v2FailedWritesCount}`);
   }
   if (v2SweepErrorCount > 0) {
      errorReasons.push(`v2_sweep_failed:${v2SweepErrorCount}`);
   }
   if (v2LockFlushErrorCount > 0) {
      errorReasons.push(`v2_lock_flush_failed:${v2LockFlushErrorCount}`);
   }
   if (hasPartialGroupFailure) errorReasons.push("partial_group_fetch_failure");
   const errorSummary =
      errorReasons.length > 0 ? errorReasons.join(", ") : null;

   const hasMutations =
      v1ChangedCount > 0 ||
      v2Result.writesCount > 0 ||
      v2SweepFlushedCount > 0 ||
      v2LockFlushFlushedCount > 0 ||
      lockedChallengesCount > 0;

   const durationMs = Date.now() - startTime;
   log.info("Ingest complete", {
      challengeId: challenge.id,
      challengeTitle: challenge.title,
      logDate: logDate.toISOString().slice(0, 10),
      matchedCount,
      upsertedCount,
      v1ChangedCount,
      v2Enabled: v2Result.enabled,
      v2WritesCount: v2Result.writesCount,
      v2Failed,
      v2FlagReadFailed,
      v2FailedWritesCount,
      v2SweepFlushedCount,
      v2SweepErrorCount,
      v2LockFlushFlushedCount,
      v2LockFlushErrorCount,
      v2NoopCount: v2Result.noopCount,
      lockedChallengesCount,
      hasPartialGroupFailure,
      hasErrors,
      skippedOverrides,
      protectedRollovers,
      protectedZeroDrops,
      cappedCount,
      sessionCappedCount,
      unlinkedCount,
      durationMs,
   });

   return {
      success: true,
      challengeId: challenge.id,
      challengeTitle: challenge.title,
      logDate,
      matchedCount,
      unlinkedCount,
      skippedOverrides,
      protectedRollovers,
      protectedZeroDrops,
      cappedCount,
      sessionCappedCount,
      upsertedCount,
      v1ChangedCount,
      lockedChallengesCount,
      v2Enabled: v2Result.enabled,
      v2RolloutMode: v2Result.rolloutMode,
      v2EvaluatedCount: v2Result.evaluatedCount,
      v2NoopCount: v2Result.noopCount,
      v2WritesCount: v2Result.writesCount,
      v2Failed,
      v2FlagReadFailed,
      v2FailedWritesCount,
      v2SweepFlushedCount,
      v2SweepErrorCount,
      v2LockFlushFlushedCount,
      v2LockFlushErrorCount,
      hasPartialGroupFailure,
      hasErrors,
      errorSummary,
      v2Actions: v2Result.actions,
      hasMutations,
      durationMs,
   };
}

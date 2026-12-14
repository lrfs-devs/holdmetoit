import { prisma } from "./client.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import {
   capChallengeTargetSeconds,
   capCountedDailyStudySeconds,
   MAX_COUNTED_DAILY_STUDY_SECONDS,
} from "../config/limits.js";
import { getEffectiveSettings } from "../config/settings.js";
import {
   flushOpenV2SessionsForChallenge,
   flushOpenV2SessionsForLockedChallenges,
} from "../ingest/daily-study-log-v2.js";

export const CHALLENGE_GRACE_WINDOW_MS = 0; // Grace period removed: challenges lock immediately upon ending

/**
 * Isolates experimental DailyStudyLogV2 lock flush from V1 challenge reconciliation
 * so a V2 failure never blocks V1 accountability or triggers RECONCILIATION_FAILED.
 */
async function safeFlushOpenV2Sessions({ challenge, settings, log }) {
   if (!challenge?.id) return { flushedCount: 0, errorCount: 0 };
   const stats = { flushedCount: 0, errorCount: 0 };
   try {
      await flushOpenV2SessionsForChallenge({
         challenge,
         settings,
         stats,
         log,
      });
      return stats;
   } catch (flushErr) {
      log.error(
         "Failed to flush open DailyStudyLogV2 sessions during challenge lock (V1 accountability unaffected):",
         {
            challengeId: challenge.id,
            error: flushErr?.message || String(flushErr),
         }
      );
      return {
         flushedCount: stats.flushedCount,
         errorCount: Math.max(1, stats.errorCount),
      };
   }
}

async function safeFlushOpenV2SessionsById({ challengeId, settings, log }) {
   if (!challengeId) return { flushedCount: 0, errorCount: 0 };
   const stats = { flushedCount: 0, errorCount: 0 };
   try {
      const challenge = prisma.challenge?.findUnique
         ? await prisma.challenge.findUnique({
              where: { id: challengeId },
              select: {
                 id: true,
                 title: true,
                 startAt: true,
                 endAt: true,
                 resultsLockedAt: true,
              },
           })
         : null;
      if (!challenge) return stats;
      await flushOpenV2SessionsForChallenge({
         challenge,
         settings,
         stats,
         log,
      });
      return stats;
   } catch (flushErr) {
      log.error(
         "Failed to flush open DailyStudyLogV2 sessions during reconciliation retry (V1 accountability unaffected):",
         {
            challengeId,
            error: flushErr?.message || String(flushErr),
         }
      );
      return {
         flushedCount: stats.flushedCount,
         errorCount: Math.max(1, stats.errorCount),
      };
   }
}

async function safeSweepLockedOpenV2Sessions({ now, settings, log }) {
   const stats = { flushedCount: 0, errorCount: 0 };
   try {
      await flushOpenV2SessionsForLockedChallenges({
         nowUtc: now,
         settings,
         stats,
         log,
      });
      return stats;
   } catch (sweepErr) {
      log.error(
         "Failed to sweep pending open DailyStudyLogV2 sessions on locked challenges (V1 unaffected):",
         {
            error: sweepErr?.message || String(sweepErr),
         }
      );
      return {
         flushedCount: stats.flushedCount,
         errorCount: Math.max(1, stats.errorCount),
      };
   }
}

function recordV2SweepOrLockStats(options, kind, result) {
   if (!options?.v2SweepStats || typeof options.v2SweepStats !== "object") {
      return;
   }
   const flushed = Number(result?.flushedCount || 0);
   const errors = Number(result?.errorCount || 0);
   if (kind === "sweep") {
      options.v2SweepStats.flushedCount =
         (options.v2SweepStats.flushedCount || 0) + flushed;
      options.v2SweepStats.errorCount =
         (options.v2SweepStats.errorCount || 0) + errors;
   } else {
      options.v2SweepStats.lockFlushFlushedCount =
         (options.v2SweepStats.lockFlushFlushedCount || 0) + flushed;
      options.v2SweepStats.lockFlushErrorCount =
         (options.v2SweepStats.lockFlushErrorCount || 0) + errors;
   }
}

/**
 * Computes the lifecycle state of a challenge relative to a given UTC instant.
 * States:
 * - 'LOCKED': resultsLockedAt is set and has passed (logging prohibited).
 * - 'UPCOMING': now is before challenge startAt (logging prohibited).
 * - 'ACTIVE': now is within [startAt, endAt] and challenge is not locked.
 * - 'EXPIRED': now is past endAt (logging prohibited; auto-lock triggers).
 *
 * @param {object} challenge
 * @param {Date|string|number} [nowUtc=new Date()]
 * @returns {{ state: 'LOCKED'|'UPCOMING'|'ACTIVE'|'EXPIRED', canIngest: boolean, isGracePeriod: boolean, day7End: Date }}
 */
export function getChallengeLifecycle(challenge, nowUtc = new Date()) {
   const now = new Date(nowUtc).getTime();
   const start = new Date(challenge.startAt).getTime();
   const end = new Date(challenge.endAt).getTime();
   const day7End = new Date(end);

   if (
      challenge.resultsLockedAt &&
      new Date(challenge.resultsLockedAt).getTime() <= now
   ) {
      return {
         state: "LOCKED",
         canIngest: false,
         isGracePeriod: false,
         day7End,
      };
   }
   if (now < start) {
      return {
         state: "UPCOMING",
         canIngest: false,
         isGracePeriod: false,
         day7End,
      };
   }
   if (now <= end) {
      return {
         state: "ACTIVE",
         canIngest: true,
         isGracePeriod: false,
         day7End,
      };
   }
   return { state: "EXPIRED", canIngest: false, isGracePeriod: false, day7End };
}

/**
 * Automatically locks any challenges whose completion timestamp (endAt) has passed
 * and that have not yet been locked. Writes an immutable system AuditLog
 * with actionType: 'CHALLENGE_LOCKED' and auditReason: 'challenge ended'.
 *
 * @param {Date|string|number} [nowUtc=new Date()]
 * @param {import('winston').Logger} [log=logger]
 * @returns {Promise<Array<object>>}
 */
export async function lockExpiredChallengesAfterGrace(
   nowUtc = new Date(),
   log = logger,
   options = {}
) {
   const now = new Date(nowUtc);
   const cutoff = now;

   // Retry previously failed challenge accountability reconciliations
   if (prisma.auditLog?.findMany) {
      try {
         const failedReconciliations = await prisma.auditLog.findMany({
            where: { actionType: "RECONCILIATION_FAILED" },
            select: { id: true, challengeId: true },
         });
         for (const record of failedReconciliations) {
            if (!record.challengeId) continue;
            try {
               const retryFlush = await safeFlushOpenV2SessionsById({
                  challengeId: record.challengeId,
                  settings: options.settings,
                  log,
               });
               recordV2SweepOrLockStats(options, "lockFlush", retryFlush);
               await reconcileChallengeAccountability(
                  record.challengeId,
                  now,
                  log,
                  options
               );
               if (prisma.auditLog?.delete) {
                  await prisma.auditLog
                     .delete({ where: { id: record.id } })
                     .catch(() => {});
               }
            } catch (retryErr) {
               log.error(
                  "Failed to retry challenge accountability reconciliation:",
                  {
                     challengeId: record.challengeId,
                     error: retryErr?.message,
                  }
               );
            }
         }
      } catch (checkErr) {
         log.error("Failed to check for unreconciled challenges:", {
            error: checkErr?.message,
         });
      }
   }

   // Sweep any already-locked challenges (host manual lock or earlier transient V2 lock flush error)
   // that still have open non-override V2 rows, clamping strictly to challenge.endAt (zero grace).
   const sweepResult = await safeSweepLockedOpenV2Sessions({
      now,
      settings: options.settings,
      log,
   });
   recordV2SweepOrLockStats(options, "sweep", sweepResult);

   // Find challenges whose endAt has passed and resultsLockedAt is null (zero grace period)
   const expiredUnlocked = await prisma.challenge.findMany({
      where: {
         resultsLockedAt: null,
         endAt: { lte: cutoff },
      },
      select: {
         id: true,
         title: true,
         startAt: true,
         endAt: true,
         resultsLockedAt: true,
      },
   });

   if (!expiredUnlocked || expiredUnlocked.length === 0) {
      return [];
   }

   const settings = options.settings || (await getEffectiveSettings({ log }));
   const maxCountedDailyStudySeconds =
      settings.maxCountedDailyStudySeconds ?? MAX_COUNTED_DAILY_STUDY_SECONDS;
   const capAtTarget = settings.capChallengeHoursAtTarget ?? true;

   const locked = [];

   for (const challenge of expiredUnlocked) {
      // Atomic update ensures idempotency across concurrent instances
      const updateResult = await prisma.challenge.updateMany({
         where: {
            id: challenge.id,
            resultsLockedAt: null,
         },
         data: {
            resultsLockedAt: now,
            lockedMaxCountedDailyStudySeconds: maxCountedDailyStudySeconds,
            lockedCapChallengeHoursAtTarget: capAtTarget,
         },
      });

      if (updateResult.count > 0) {
         await prisma.auditLog.create({
            data: {
               challengeId: challenge.id,
               actorId: null,
               actorUsername: "system",
               actorDisplayName: "YPT Auto-Lock",
               actionType: "CHALLENGE_LOCKED",
               targetEntityId: challenge.id,
               targetEntityType: "CHALLENGE",
               targetEntityName: challenge.title,
               previousValue: { resultsLockedAt: null },
               newValue: {
                  resultsLockedAt: now.toISOString(),
                  lockedCapChallengeHoursAtTarget: capAtTarget,
                  title: "challenge ended",
                  autoLocked: true,
               },
               auditReason: "challenge ended",
               createdAt: now,
            },
         });

         log.info("Challenge auto-locked: challenge ended.", {
            challengeId: challenge.id,
            challengeTitle: challenge.title,
            resultsLockedAt: now.toISOString(),
            lockedCapChallengeHoursAtTarget: capAtTarget,
         });

         const directFlush = await safeFlushOpenV2Sessions({
            challenge,
            settings: options.settings,
            log,
         });
         recordV2SweepOrLockStats(options, "lockFlush", directFlush);

         try {
            await reconcileChallengeAccountability(challenge.id, now, log, {
               ...options,
               settings,
            });
         } catch (reconcileErr) {
            log.error(
               "Failed to reconcile challenge accountability during auto-lock:",
               {
                  challengeId: challenge.id,
                  error: reconcileErr?.message,
               }
            );
            if (prisma.auditLog?.create) {
               await prisma.auditLog
                  .create({
                     data: {
                        challengeId: challenge.id,
                        actorId: null,
                        actorUsername: "system",
                        actorDisplayName: "YPT Auto-Lock",
                        actionType: "RECONCILIATION_FAILED",
                        targetEntityId: challenge.id,
                        targetEntityType: "CHALLENGE",
                        targetEntityName: challenge.title,
                        previousValue: { resultsLockedAt: now.toISOString() },
                        newValue: {
                           autoLocked: true,
                           error: reconcileErr?.message,
                        },
                        auditReason:
                           "Failed to reconcile challenge accountability during auto-lock",
                        createdAt: now,
                     },
                  })
                  .catch(() => {});
            }
         }

         locked.push({
            ...challenge,
            resultsLockedAt: now,
            lockedMaxCountedDailyStudySeconds: maxCountedDailyStudySeconds,
            lockedCapChallengeHoursAtTarget: capAtTarget,
         });
      }
   }

   return locked;
}

/**
 * Dynamically resolves the active challenge from the database using strict UTC time.
 * Evaluates locking (resultsLockedAt) and the active window (startAt <= now <= endAt).
 *
 * @param {Date} [nowUtc=new Date()]
 * @param {object} [options]
 * @param {boolean} [options.allowFallback=false] - If true, falls back to the most recently ended challenge
 * @returns {Promise<object|null>}
 */
export async function getActiveChallenge(nowUtc = new Date(), options = {}) {
   const { allowFallback = false, skipAutoLock = false } = options;
   const now = new Date(nowUtc);

   // 0. Auto-lock any challenges whose end time has passed (unless caller just ran it)
   if (!skipAutoLock) {
      await lockExpiredChallengesAfterGrace(now, logger, options);
   }

   // 1. Check if an explicit challenge ID was provided in environment
   if (env.ACTIVE_CHALLENGE_ID) {
      const explicit = await prisma.challenge.findUnique({
         where: { id: env.ACTIVE_CHALLENGE_ID },
      });
      if (explicit) {
         explicit.lifecycle = getChallengeLifecycle(explicit, now);
         return explicit;
      }
      logger.warn(
         "Configured ACTIVE_CHALLENGE_ID not found. Falling back to dynamic query.",
         { activeChallengeId: env.ACTIVE_CHALLENGE_ID }
      );
   }

   // 2. Query candidates that started in the past and whose end time hasn't passed
   const candidates = await prisma.challenge.findMany({
      where: {
         startAt: { lte: now },
         endAt: { gte: now },
         OR: [{ resultsLockedAt: null }, { resultsLockedAt: { gt: now } }],
      },
      orderBy: { startAt: "desc" },
   });

   for (const candidate of candidates) {
      const lifecycle = getChallengeLifecycle(candidate, now);
      if (lifecycle.canIngest) {
         candidate.lifecycle = lifecycle;
         return candidate;
      }
   }

   // 3. Fallback: Only if explicitly requested by caller (e.g. CLI tools with --fallback)
   if (allowFallback) {
      const latest = await prisma.challenge.findFirst({
         orderBy: { endAt: "desc" },
      });

      if (latest) {
         latest.lifecycle = getChallengeLifecycle(latest, now);
         logger.warn(
            "No challenge currently active. Using the latest challenge instead.",
            {
               nowUtc: now.toISOString(),
               challengeId: latest.id,
               challengeTitle: latest.title,
            }
         );
         return latest;
      }
   }

   return null;
}

/**
 * Builds an in-memory lookup map of YPT User ID -> ChallengeParticipant
 * @param {string} challengeId
 * @returns {Promise<Map<string, { participantId: string, userId: string, yptId: string, displayName: string, username: string }>>}
 */
export async function getParticipantMap(challengeId) {
   if (!challengeId) return new Map();

   const participants = await prisma.challengeParticipant.findMany({
      where: { challengeId },
      include: {
         user: {
            select: {
               id: true,
               yptId: true,
               username: true,
               displayName: true,
            },
         },
      },
   });

   const map = new Map();

   for (const p of participants) {
      const yptId = p.user?.yptId ? String(p.user.yptId).trim() : null;
      if (yptId) {
         map.set(yptId, {
            participantId: p.id,
            userId: p.userId,
            yptId,
            username: p.user.username || "",
            displayName: p.user.displayName || p.user.username || "Participant",
         });
      }
   }

   return map;
}

/**
 * Reconciles the three-condition accountability invariant (Law L6) upon challenge locking:
 * Condition 1: Target hours met (deficitSeconds === 0)
 * Condition 2: All challenge-linked weekly tasks completed
 * Condition 3: In a winning team (ties are draws: all teams with maximum score win; in SOLOS format or no teams, individual)
 *
 * Participants meeting all 3 conditions receive status 'NORMAL'.
 * Participants failing any condition receive status 'PUNISHED' and a PunishmentRecord entry.
 * Excused/pardoned participants retain their excused status.
 *
 * @param {string} challengeId
 * @param {Date|string|number} [now=new Date()]
 * @param {import('winston').Logger} [log=logger]
 */
export async function reconcileChallengeAccountability(
   challengeId,
   now = new Date(),
   log = logger,
   options = {}
) {
   if (!prisma.challenge?.findUnique) {
      return;
   }

   const settings = options.settings || (await getEffectiveSettings({ log }));

   const challenge = await prisma.challenge.findUnique({
      where: { id: challengeId },
      include: {
         teams: { where: { isDeleted: false }, select: { id: true } },
         participants: {
            include: {
               dailyStudyLogs: true,
               punishmentRecords: true,
            },
         },
      },
   });

   if (!challenge) {
      return;
   }

   const maxCountedSeconds =
      typeof challenge.lockedMaxCountedDailyStudySeconds === "number"
         ? challenge.lockedMaxCountedDailyStudySeconds
         : (settings.maxCountedDailyStudySeconds ??
           MAX_COUNTED_DAILY_STUDY_SECONDS);

   // Honor the locked snapshot when persisted; otherwise fall back to effective
   // settings (default true) so legacy locked challenges stay consistent with the scoreboard.
   const capAtTarget =
      typeof challenge.lockedCapChallengeHoursAtTarget === "boolean"
         ? challenge.lockedCapChallengeHoursAtTarget
         : (settings.capChallengeHoursAtTarget ?? true);

   const allParticipants = challenge.participants || [];
   const evaluatedParticipants = allParticipants.filter((p) => !p.isWithdrawn);
   const participantUserIds = evaluatedParticipants
      .map((p) => p.userId)
      .filter(Boolean);

   const weeklyTasks =
      participantUserIds.length > 0 && prisma.task?.findMany
         ? await prisma.task.findMany({
              where: {
                 challengeId,
                 taskType: "WEEKLY",
                 isDeleted: false,
                 userId: { in: participantUserIds },
              },
              select: { userId: true, status: true },
           })
         : [];

   const weeklyTasksByUser = new Map();
   for (const task of weeklyTasks) {
      const list = weeklyTasksByUser.get(task.userId) || [];
      list.push(task);
      weeklyTasksByUser.set(task.userId, list);
   }

   // Aggregate team totals using capped study seconds (Law L1 / Law L8).
   // Withdrawn participants count toward team totals for logs on or before withdrawalAt.
   const teamTotals = new Map();
   for (const team of challenge.teams || []) {
      teamTotals.set(team.id, 0);
   }

   for (const p of allParticipants) {
      if (p.teamId && teamTotals.has(p.teamId)) {
         const eligibleLogs = p.isWithdrawn
            ? (p.dailyStudyLogs || []).filter((logEntry) => {
                 if (!p.withdrawalAt) return true;
                 const withdrawalTime = new Date(p.withdrawalAt).getTime();
                 if (Number.isNaN(withdrawalTime)) return true;
                 if (logEntry.createdAt) {
                    const createdTime = new Date(logEntry.createdAt).getTime();
                    if (!Number.isNaN(createdTime)) {
                       return createdTime <= withdrawalTime;
                    }
                 }
                 if (logEntry.logDate) {
                    const logDateKey = new Date(logEntry.logDate)
                       .toISOString()
                       .slice(0, 10);
                    const withdrawalDateKey = new Date(p.withdrawalAt)
                       .toISOString()
                       .slice(0, 10);
                    return logDateKey <= withdrawalDateKey;
                 }
                 return true;
              })
            : p.dailyStudyLogs || [];

         const dailyCappedSeconds = eligibleLogs.reduce(
            (sum, logEntry) =>
               sum +
               capCountedDailyStudySeconds(
                  logEntry.durationSeconds || 0,
                  maxCountedSeconds
               ),
            0
         );
         const loggedSeconds = capChallengeTargetSeconds(
            dailyCappedSeconds,
            p.targetSeconds || 0,
            capAtTarget
         );
         teamTotals.set(p.teamId, teamTotals.get(p.teamId) + loggedSeconds);
      }
   }

   // Find max score and winning team IDs
   let maxTeamScore = 0;
   for (const score of teamTotals.values()) {
      if (score > maxTeamScore) {
         maxTeamScore = score;
      }
   }

   const winningTeamIds = [];
   for (const [teamId, score] of teamTotals.entries()) {
      if (score === maxTeamScore) {
         winningTeamIds.push(teamId);
      }
   }

   const isSoloChallenge =
      challenge.format === "SOLOS" || (challenge.teams || []).length === 0;

   const punishedParticipantIds = [];
   const savedParticipantIds = [];

   for (const p of evaluatedParticipants) {
      const isExcused =
         p.status === "EXCUSED" ||
         (p.punishmentRecords || []).some((r) => r.isPardoned);

      if (isExcused) {
         continue;
      }

      const loggedSeconds = (p.dailyStudyLogs || []).reduce(
         (sum, logEntry) =>
            sum +
            capCountedDailyStudySeconds(
               logEntry.durationSeconds || 0,
               maxCountedSeconds
            ),
         0
      );
      const hoursMet = loggedSeconds >= (p.targetSeconds || 0);

      const userTasks = weeklyTasksByUser.get(p.userId) || [];
      const allWeeklyTasksCompleted = userTasks.every(
         (t) => t.status === "COMPLETED"
      );

      const inWinningTeam =
         isSoloChallenge ||
         (p.teamId != null && winningTeamIds.includes(p.teamId));

      const isSaved = hoursMet && allWeeklyTasksCompleted && inWinningTeam;

      if (isSaved) {
         savedParticipantIds.push(p.id);
      } else {
         punishedParticipantIds.push(p.id);
      }
   }

   const executeAccountabilityMutations = async (tx) => {
      if (
         savedParticipantIds.length > 0 &&
         tx.challengeParticipant?.updateMany
      ) {
         await tx.challengeParticipant.updateMany({
            where: { id: { in: savedParticipantIds } },
            data: { status: "NORMAL" },
         });
      }

      if (
         punishedParticipantIds.length > 0 &&
         tx.challengeParticipant?.updateMany
      ) {
         await tx.challengeParticipant.updateMany({
            where: { id: { in: punishedParticipantIds } },
            data: { status: "PUNISHED" },
         });
      }

      if (tx.punishmentRecord?.deleteMany) {
         await tx.punishmentRecord.deleteMany({
            where: { challengeId, isPardoned: false },
         });
      }

      if (
         punishedParticipantIds.length > 0 &&
         tx.punishmentRecord?.createMany
      ) {
         await tx.punishmentRecord.createMany({
            data: punishedParticipantIds.map((participantId) => ({
               challengeId,
               participantId,
            })),
         });
      }
   };

   if (typeof prisma.$transaction === "function") {
      await prisma.$transaction(executeAccountabilityMutations);
   } else {
      await executeAccountabilityMutations(prisma);
   }

   log.info("Challenge accountability reconciled after lock.", {
      challengeId,
      punishedCount: punishedParticipantIds.length,
      savedCount: savedParticipantIds.length,
   });

   return {
      punishedParticipantIds,
      savedParticipantIds,
   };
}

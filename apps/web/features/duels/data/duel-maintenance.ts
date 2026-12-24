import { prisma } from "@/core/db";
import { createLogger, logEvents } from "@/core/observability/logger";
import { lockChallengeResults } from "@/features/challenges/data/challenge-admin.repository";
import { expireStaleDuelInvites } from "./duel.repository";

const logger = createLogger("duels.maintenance");

/** Covers two missed daily runs. */
const REFRESH_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Expires unanswered invites and locks duels that have ended. Duel arenas have
 * no host, so nothing else locks them.
 */
export async function runDuelMaintenance(now: Date = new Date()) {
   const expiredInvites = await expireStaleDuelInvites(now);
   const due = await prisma.duel.findMany({
      where: {
         status: "ACCEPTED",
         challenge: {
            isDeleted: false,
            resultsLockedAt: null,
            endAt: { lt: now },
            // A reopened duel waits for the admin to lock it again.
            auditLogs: { none: { actionType: "CHALLENGE_UNLOCKED" } },
         },
      },
      select: { challengeId: true },
      take: 100,
   });

   const lockedChallengeIds: string[] = [];
   let failed = 0;
   for (const { challengeId } of due) {
      if (!challengeId) continue;
      try {
         // No trophies or coins: friendly duels would be easy to farm.
         await lockChallengeResults(
            challengeId,
            { id: null, username: "system" },
            { settleTrophies: false, settleRewards: false, scheduled: true }
         );
         lockedChallengeIds.push(challengeId);
      } catch (error) {
         failed++;
         logger.error(logEvents.appError, {
            context: { challengeId },
            error,
         });
      }
   }

   // A run can stop between a lock and its cache refresh, so report every
   // recently locked duel. Refreshing one twice is harmless.
   const recent = await prisma.duel.findMany({
      where: {
         status: "ACCEPTED",
         challenge: {
            isDeleted: false,
            resultsLockedAt: {
               gte: new Date(now.getTime() - REFRESH_WINDOW_MS),
            },
         },
      },
      select: { challengeId: true },
   });
   const refreshChallengeIds = [
      ...new Set([
         ...lockedChallengeIds,
         ...recent.flatMap((duel) => duel.challengeId ?? []),
      ]),
   ];

   return { expiredInvites, lockedChallengeIds, refreshChallengeIds, failed };
}

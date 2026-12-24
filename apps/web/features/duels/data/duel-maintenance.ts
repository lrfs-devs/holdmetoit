import { prisma } from "@/core/db";
import { createLogger, logEvents } from "@/core/observability/logger";
import { lockChallengeResults } from "@/features/challenges/data/challenge-admin.repository";
import { expireStaleDuelInvites } from "./duel.repository";

const logger = createLogger("duels.maintenance");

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
            { id: "system", username: "system" },
            { settleTrophies: false, settleRewards: false }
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

   return { expiredInvites, lockedChallengeIds, failed };
}

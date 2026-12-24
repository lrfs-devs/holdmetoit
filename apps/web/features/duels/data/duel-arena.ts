import { prisma } from "@/core/db";
import { filterLogsBeforeWithdrawal } from "@/features/challenges/domain/withdrawal";
import { sumLoggedSeconds } from "@/features/leaderboard/domain/catch-up-presentation";
import { getEffectiveYptSettingsStrict } from "@/features/ypt-settings/data/ypt-settings.repository";
import { evaluateDuelOutcome } from "../domain/duel-outcome";
import { buildDuelScoreboard } from "../domain/duel-scoreboard";

/** Head-to-head view of a duel arena, or null for any other challenge. */
export async function getDuelArena(challengeId: string) {
   const challenge = await prisma.challenge.findUnique({
      where: { id: challengeId },
      include: {
         duel: { select: { id: true } },
         participants: {
            orderBy: { teamId: "asc" },
            include: {
               dailyStudyLogs: true,
               punishmentRecords: true,
               user: { select: { displayName: true, username: true } },
            },
         },
      },
   });
   if (!challenge?.duel || challenge.participants.length !== 2) return null;

   const maxCounted =
      challenge.lockedMaxCountedDailyStudySeconds ??
      (await getEffectiveYptSettingsStrict(prisma)).maxCountedDailyStudySeconds;
   const weekly = await prisma.task.findMany({
      where: { challengeId, taskType: "WEEKLY", isDeleted: false },
      select: { userId: true, status: true },
   });

   const [a, b] = challenge.participants.map((p) => ({
      participantId: p.id,
      userId: p.userId,
      name: p.user.displayName || p.user.username || "Scholar",
      targetSeconds: p.targetSeconds,
      scoredSeconds: sumLoggedSeconds(
         p.isWithdrawn
            ? filterLogsBeforeWithdrawal(p.dailyStudyLogs, p.withdrawalAt)
            : p.dailyStudyLogs,
         maxCounted
      ),
      weeklyTasks: weekly.filter((t) => t.userId === p.userId),
      hasForfeited: p.isWithdrawn,
      isExcused:
         p.status === "EXCUSED" ||
         p.punishmentRecords.some((r) => r.isPardoned),
   }));

   return {
      names: [a.name, b.name] as const,
      scoreboard: buildDuelScoreboard({
         startAt: challenge.startAt,
         endAt: challenge.endAt,
         a,
         b,
      }),
      // A verdict only exists once results are locked.
      outcome: challenge.resultsLockedAt ? evaluateDuelOutcome(a, b) : null,
   };
}

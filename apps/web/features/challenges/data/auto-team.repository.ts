import { prisma } from "@/core/db";
import { isTeamFormationDone } from "@holdmetoit/discord";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import { calculateChallengeStatus } from "@/features/challenges/domain/challenge-lifecycle";
import {
   canAutoCreateTeams,
   isAutoTeamFormatSupported,
   selectAutoTeamCandidates,
   type AutoTeamCandidateInput,
   type AutoTeamHistoricalBattleInput,
   type AutoTeamPreset,
   type AutoTeamTeamInput,
} from "@/features/challenges/domain/auto-team-creation";
import { getEffectiveYptSettings } from "@/features/ypt-settings/data/ypt-settings.repository";

export interface AutoTeamPlanContext {
   challengeId: string;
   format: string;
   status: "UPCOMING" | "ACTIVE" | "COMPLETED";
   resultsLockedAt: Date | string | null;
   teams: AutoTeamTeamInput[];
   teamColors: Array<{ teamId: string; color: string | null }>;
   candidates: AutoTeamCandidateInput[];
}

export interface ApplyAutoTeamPresetParams {
   challengeId: string;
   preset: AutoTeamPreset;
   admin: { id: string; username: string };
}

export async function getAutoTeamPlanContext({
   challengeId,
}: {
   challengeId: string;
}): Promise<AutoTeamPlanContext> {
   const challenge = await prisma.challenge.findUnique({
      where: { id: challengeId },
      select: {
         id: true,
         format: true,
         startAt: true,
         endAt: true,
         resultsLockedAt: true,
      },
   });

   if (!challenge) {
      throw new Error("Challenge not found.");
   }

   const status = calculateChallengeStatus(challenge);
   const teamRows = await prisma.team.findMany({
      where: { challengeId, isDeleted: false },
      orderBy: { sortOrder: "asc" },
      select: {
         id: true,
         name: true,
         color: true,
         maxMembers: true,
         _count: {
            select: {
               participants: { where: { isWithdrawn: false } },
            },
         },
      },
   });
   const teams: AutoTeamTeamInput[] = teamRows.map((team) => ({
      teamId: team.id,
      name: team.name,
      maxMembers:
         team.maxMembers == null
            ? null
            : Math.max(0, team.maxMembers - team._count.participants),
   }));
   const teamColors = teamRows.map((team) => ({
      teamId: team.id,
      color: team.color ?? null,
   }));

   const participants = await prisma.challengeParticipant.findMany({
      where: { challengeId, isWithdrawn: false, teamId: null },
      select: {
         id: true,
         userId: true,
         targetSeconds: true,
         user: { select: { displayName: true, username: true } },
      },
   });

   const recentBattlesByUserId = new Map<
      string,
      AutoTeamHistoricalBattleInput[]
   >();
   const candidateUserIds = [
      ...new Set(participants.map(({ userId }) => userId)),
   ];

   if (candidateUserIds.length > 0) {
      const [effectiveSettings, historicalParticipants] = await Promise.all([
         getEffectiveYptSettings(),
         prisma.challengeParticipant.findMany({
            where: {
               userId: { in: candidateUserIds },
               challengeId: { not: challengeId },
               isWithdrawn: false,
               challenge: {
                  is: {
                     isDeleted: false,
                     resultsLockedAt: { not: null },
                  },
               },
            },
            select: {
               userId: true,
               targetSeconds: true,
               challenge: {
                  select: {
                     id: true,
                     title: true,
                     startAt: true,
                     endAt: true,
                     resultsLockedAt: true,
                     lockedMaxCountedDailyStudySeconds: true,
                     lockedCapChallengeHoursAtTarget: true,
                  },
               },
               dailyStudyLogs: {
                  select: { logDate: true, durationSeconds: true },
               },
            },
         }),
      ]);

      for (const historicalParticipant of historicalParticipants) {
         const battle = historicalParticipant.challenge;
         if (!battle.resultsLockedAt) {
            continue;
         }

         const userBattles =
            recentBattlesByUserId.get(historicalParticipant.userId) ?? [];
         userBattles.push({
            challengeId: battle.id,
            title: battle.title,
            startAt: battle.startAt,
            endAt: battle.endAt,
            resultsLockedAt: battle.resultsLockedAt,
            targetSeconds: historicalParticipant.targetSeconds,
            maxCountedDailyStudySeconds:
               battle.lockedMaxCountedDailyStudySeconds ??
               effectiveSettings.maxCountedDailyStudySeconds,
            capAtTarget:
               battle.lockedCapChallengeHoursAtTarget ??
               effectiveSettings.capChallengeHoursAtTarget,
            dailyLogs: historicalParticipant.dailyStudyLogs,
         });
         recentBattlesByUserId.set(historicalParticipant.userId, userBattles);
      }
   }

   const candidates = selectAutoTeamCandidates(
      participants.map((participant) => ({
         participantId: participant.id,
         targetSeconds: participant.targetSeconds,
         name:
            participant.user?.displayName ??
            participant.user?.username ??
            "Participant",
         recentBattles: recentBattlesByUserId.get(participant.userId) ?? [],
      }))
   );

   return {
      challengeId,
      format: challenge.format,
      status,
      resultsLockedAt: challenge.resultsLockedAt,
      teams,
      teamColors,
      candidates,
   };
}

/**
 * Assigns the participants listed in the preset to their teams.
 *
 * The challenge row is locked FOR UPDATE first (same pattern as
 * `updateDuoTeamIdentity`) so a concurrent roster edit cannot slip in.
 * Every participant must still be unassigned; otherwise a stale-plan
 * error is thrown and the transaction rolls back.
 */
export async function applyAutoTeamPreset(
   params: ApplyAutoTeamPresetParams
): Promise<{
   assigned: Array<{ participantId: string; userId: string }>;
   teamFormationDone: boolean;
}> {
   const assigned: Array<{ participantId: string; userId: string }> = [];
   let teamFormationDone = false;

   await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Challenge" WHERE "id" = ${params.challengeId} FOR UPDATE`;

      const challenge = await tx.challenge.findUnique({
         where: { id: params.challengeId },
      });

      if (!challenge || challenge.isDeleted) {
         throw new Error("Challenge not found.");
      }

      const status = calculateChallengeStatus(challenge);

      if (
         !canAutoCreateTeams({
            status,
            resultsLockedAt: challenge.resultsLockedAt,
         })
      ) {
         throw new Error(
            "Auto team creation is only available before results are locked."
         );
      }

      if (!isAutoTeamFormatSupported(challenge.format)) {
         throw new Error(
            "Auto team creation is only available for Team vs Team and Duos challenges."
         );
      }

      const participantIdsToTeamId = new Map<string, string>();
      for (const assignment of params.preset.assignments) {
         if (assignment.kind !== "team" && assignment.kind !== "duo") {
            continue;
         }
         for (const participantId of assignment.participantIds) {
            participantIdsToTeamId.set(participantId, assignment.teamId);
         }
      }

      for (const participantId of participantIdsToTeamId.keys()) {
         const participant = await tx.challengeParticipant.findUnique({
            where: { id: participantId },
            select: {
               id: true,
               challengeId: true,
               teamId: true,
               isWithdrawn: true,
            },
         });

         if (
            !participant ||
            participant.challengeId !== params.challengeId ||
            participant.isWithdrawn ||
            participant.teamId !== null
         ) {
            throw new Error("Roster changed while applying the preset.");
         }
      }

      const assignedCountByTeamId = new Map<string, number>();
      for (const teamId of participantIdsToTeamId.values()) {
         assignedCountByTeamId.set(
            teamId,
            (assignedCountByTeamId.get(teamId) ?? 0) + 1
         );
      }

      for (const [teamId, assignedCount] of assignedCountByTeamId) {
         const team = await tx.team.findUnique({
            where: { id: teamId },
         });

         if (
            !team ||
            team.challengeId !== params.challengeId ||
            team.isDeleted
         ) {
            throw new Error(`Team ${teamId} not found for this challenge.`);
         }

         const existingCount = await tx.challengeParticipant.count({
            where: { teamId, isWithdrawn: false },
         });

         if (
            team.maxMembers != null &&
            existingCount + assignedCount > team.maxMembers
         ) {
            throw new Error(
               `Team ${team.name} is full (max ${team.maxMembers} member${team.maxMembers === 1 ? "" : "s"}).`
            );
         }
      }

      for (const [participantId, teamId] of participantIdsToTeamId) {
         const participant = await tx.challengeParticipant.update({
            where: { id: participantId },
            data: { teamId },
            select: {
               id: true,
               user: {
                  select: { id: true, displayName: true, username: true },
               },
            },
         });

         assigned.push({
            participantId,
            userId: participant.user.id,
         });

         const displayName =
            participant.user?.displayName ??
            participant.user?.username ??
            "Participant";

         await recordAuditEvent(
            {
               actorId: params.admin.id,
               actorUsername: params.admin.username,
               actionType: "ROSTER_AUTO_ASSIGNED",
               targetEntityId: participant.id,
               targetEntityType: "PARTICIPANT",
               targetEntityName: displayName,
               challengeId: params.challengeId,
               previousValue: { teamId: null },
               newValue: { teamId },
               auditReason: `Auto team assignment for ${displayName}`,
            },
            { transactionClient: tx }
         );
      }

      const activeParticipants = await tx.challengeParticipant.findMany({
         where: { challengeId: params.challengeId, isWithdrawn: false },
         select: { teamId: true },
      });
      teamFormationDone = isTeamFormationDone(
         { format: challenge.format },
         activeParticipants
      );
   });

   return { assigned, teamFormationDone };
}

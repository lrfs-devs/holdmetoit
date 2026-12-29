import {
   buildAnnouncementVars,
   DEFAULT_MAX_DAILY_HOURS,
   DEFAULT_MAX_SESSION_HOURS,
   DEFAULT_SOLO_MIN_WEEKLY_HOURS,
   type AnnouncementKind,
} from "@holdmetoit/discord/announcement";
import { prisma } from "@/core/db";
import { getServerEnv } from "@/core/env/server";
import { getEffectiveYptSettings } from "@/features/ypt-settings/data/ypt-settings.repository";
import { sumLoggedSeconds } from "@/features/leaderboard/domain/catch-up-presentation";
import { filterLogsBeforeWithdrawal } from "@/features/challenges/domain/withdrawal";
import { capChallengeTargetSeconds } from "@/features/study-logs/domain/duration";
import { getAnnouncementConfig } from "./announcement.repository";

export interface ChallengeAnnouncementVarExtras {
   missingUsers?: Array<{
      discordId?: string | null;
      displayName?: string | null;
   }>;
}

/**
 * Loads a challenge snapshot (teams, participants, logs, punishments, settings,
 * placeholder config) and renders every announcement placeholder for the kind.
 */
export async function buildChallengeAnnouncementVars(
   challengeId: string,
   kind: AnnouncementKind,
   extras: ChallengeAnnouncementVarExtras = {}
): Promise<Record<string, string> | null> {
   const [challenge, yptSettings, config] = await Promise.all([
      prisma.challenge.findUnique({
         where: { id: challengeId },
         include: {
            teams: {
               where: { isDeleted: false },
               orderBy: { sortOrder: "asc" },
            },
            participants: {
               include: {
                  user: {
                     select: {
                        discordId: true,
                        displayName: true,
                        username: true,
                     },
                  },
                  dailyStudyLogs: true,
                  punishmentRecords: { select: { isPardoned: true } },
               },
            },
         },
      }),
      getEffectiveYptSettings(),
      getAnnouncementConfig(),
   ]);

   if (!challenge) return null;

   const maxCountedSeconds =
      challenge.lockedMaxCountedDailyStudySeconds ??
      yptSettings.maxCountedDailyStudySeconds;
   const capAtTarget =
      challenge.lockedCapChallengeHoursAtTarget ??
      yptSettings.capChallengeHoursAtTarget;

   const participants = challenge.participants.map((participant) => {
      const eligibleLogs = participant.isWithdrawn
         ? filterLogsBeforeWithdrawal(
              participant.dailyStudyLogs ?? [],
              participant.withdrawalAt
           )
         : (participant.dailyStudyLogs ?? []);
      const dailyCappedSeconds = sumLoggedSeconds(
         eligibleLogs,
         maxCountedSeconds
      );
      const scoredSeconds = capChallengeTargetSeconds(
         dailyCappedSeconds,
         participant.targetSeconds,
         capAtTarget
      );
      const isPunished =
         participant.status === "PUNISHED" ||
         (participant.punishmentRecords ?? []).some(
            (record) => !record.isPardoned
         );

      return {
         userId: participant.userId,
         discordId: participant.user?.discordId ?? null,
         displayName:
            participant.user?.displayName ?? participant.user?.username ?? null,
         teamId: participant.teamId,
         targetSeconds: participant.targetSeconds,
         scoredSeconds,
         status: participant.status,
         isWithdrawn: participant.isWithdrawn,
         isPunished,
      };
   });

   const maxSessionHours =
      (yptSettings.maxContinuousSessionSeconds ??
         DEFAULT_MAX_SESSION_HOURS * 3600) / 3600 || DEFAULT_MAX_SESSION_HOURS;
   const maxDailyHours =
      (yptSettings.maxCountedDailyStudySeconds ??
         DEFAULT_MAX_DAILY_HOURS * 3600) / 3600 || DEFAULT_MAX_DAILY_HOURS;
   const minWeeklyHours =
      yptSettings.soloMinWeeklyHours ?? DEFAULT_SOLO_MIN_WEEKLY_HOURS;

   return buildAnnouncementVars({
      kind,
      challenge: {
         id: challenge.id,
         title: challenge.title,
         format: challenge.format,
         startAt: challenge.startAt,
         endAt: challenge.endAt,
         hostId: challenge.hostId,
         resultsLockedAt: challenge.resultsLockedAt,
         punishmentPfpUrl: challenge.punishmentPfpUrl,
      },
      teams: challenge.teams.map((team) => ({
         id: team.id,
         name: team.name,
         iconEmoji: team.iconEmoji,
         discordRoleId: team.discordRoleId,
         sortOrder: team.sortOrder,
      })),
      participants,
      settings: { maxSessionHours, maxDailyHours, minWeeklyHours },
      config: {
         ...config,
         websiteUrl: config.websiteUrl ?? getServerEnv().AUTH_URL ?? null,
      },
      missingUsers: extras.missingUsers,
   });
}

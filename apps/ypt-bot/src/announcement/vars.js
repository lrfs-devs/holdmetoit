import {
   buildAnnouncementVars,
   DEFAULT_MAX_DAILY_HOURS,
   DEFAULT_MAX_SESSION_HOURS,
   DEFAULT_SOLO_MIN_WEEKLY_HOURS,
} from "@holdmetoit/discord/announcement";
import { prisma } from "../db/client.js";
import { env } from "../config/env.js";
import { getEffectiveSettings } from "../config/settings.js";
import {
   capChallengeTargetSeconds,
   capCountedDailyStudySeconds,
   MAX_CONTINUOUS_SESSION_SECONDS,
   MAX_COUNTED_DAILY_STUDY_SECONDS,
} from "../config/limits.js";
import { logger } from "../lib/logger.js";

async function safeQuery(fn, fallback, log, context) {
   try {
      return await fn();
   } catch (error) {
      log?.warn?.("announcement_vars_query_failed", {
         ...context,
         error: error?.message || String(error),
      });
      return fallback;
   }
}

function isLogBeforeWithdrawal(logRow, withdrawalAt) {
   if (!withdrawalAt) return true;
   const withdrawalTime = new Date(withdrawalAt).getTime();
   if (!Number.isFinite(withdrawalTime)) return true;

   if (logRow.createdAt != null) {
      const createdTime = new Date(logRow.createdAt).getTime();
      if (Number.isFinite(createdTime)) return createdTime <= withdrawalTime;
   }

   if (logRow.logDate != null) {
      const logDate = new Date(logRow.logDate);
      if (!Number.isNaN(logDate.getTime())) {
         return (
            logDate.toISOString().slice(0, 10) <=
            new Date(withdrawalTime).toISOString().slice(0, 10)
         );
      }
   }

   return true;
}

function filterLogsBeforeWithdrawal(logs, withdrawalAt) {
   if (!Array.isArray(logs)) return [];
   return logs.filter((logRow) => isLogBeforeWithdrawal(logRow, withdrawalAt));
}

export async function loadAnnouncementSettingsRow(deps = {}) {
   const db = deps.db || prisma;
   const log = deps.log || logger;
   if (typeof db?.announcementSettings?.findUnique !== "function") return null;
   return safeQuery(
      () =>
         db.announcementSettings.findUnique({
            where: { id: "default" },
         }),
      null,
      log,
      { query: "announcementSettings" }
   );
}

/**
 * Loads a full challenge snapshot (teams, participants, logs, punishments,
 * settings, placeholder config) and renders every announcement placeholder.
 */
export async function loadAnnouncementVars({
   db = prisma,
   challengeId,
   kind,
   settings: providedSettings,
   config: providedConfig,
   extra = {},
   log = logger,
} = {}) {
   if (!challengeId) return null;

   const settings =
      providedSettings || (await getEffectiveSettings({ db, log }));

   const challenge = await safeQuery(
      () =>
         db.challenge.findUnique({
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
      null,
      log,
      { challengeId, query: "challenge" }
   );

   if (!challenge) return null;

   const configRow =
      providedConfig !== undefined
         ? providedConfig
         : await loadAnnouncementSettingsRow({ db, log });

   const maxCountedSeconds =
      challenge.lockedMaxCountedDailyStudySeconds ??
      settings.maxCountedDailyStudySeconds ??
      MAX_COUNTED_DAILY_STUDY_SECONDS;
   const capAtTarget =
      challenge.lockedCapChallengeHoursAtTarget ??
      settings.capChallengeHoursAtTarget ??
      true;

   const participants = (challenge.participants || []).map((participant) => {
      const logs = participant.isWithdrawn
         ? filterLogsBeforeWithdrawal(
              participant.dailyStudyLogs,
              participant.withdrawalAt
           )
         : participant.dailyStudyLogs || [];
      let dailyCappedSeconds = 0;
      for (const logRow of logs) {
         dailyCappedSeconds += capCountedDailyStudySeconds(
            logRow.durationSeconds || 0,
            maxCountedSeconds
         );
      }
      const scoredSeconds = capChallengeTargetSeconds(
         dailyCappedSeconds,
         participant.targetSeconds || 0,
         capAtTarget
      );
      const isPunished =
         participant.status === "PUNISHED" ||
         (participant.punishmentRecords || []).some(
            (record) => !record.isPardoned
         );

      return {
         userId: participant.userId,
         discordId: participant.user?.discordId ?? null,
         displayName:
            participant.user?.displayName ?? participant.user?.username ?? null,
         teamId: participant.teamId ?? null,
         targetSeconds: participant.targetSeconds ?? 0,
         scoredSeconds,
         status: participant.status ?? null,
         isWithdrawn: Boolean(participant.isWithdrawn),
         isPunished,
      };
   });

   const maxSessionHours =
      (settings.maxContinuousSessionSeconds ?? MAX_CONTINUOUS_SESSION_SECONDS) /
         3600 || DEFAULT_MAX_SESSION_HOURS;
   const maxDailyHours =
      (settings.maxCountedDailyStudySeconds ??
         MAX_COUNTED_DAILY_STUDY_SECONDS) / 3600 || DEFAULT_MAX_DAILY_HOURS;
   const minWeeklyHours =
      settings.soloMinWeeklyHours ?? DEFAULT_SOLO_MIN_WEEKLY_HOURS;

   return buildAnnouncementVars({
      kind,
      challenge: {
         id: challenge.id,
         title: challenge.title,
         format: challenge.format,
         startAt: challenge.startAt,
         endAt: challenge.endAt,
         hostId: challenge.hostId ?? null,
         resultsLockedAt: challenge.resultsLockedAt ?? null,
         punishmentPfpUrl: challenge.punishmentPfpUrl ?? null,
      },
      teams: (challenge.teams || []).map((team) => ({
         id: team.id,
         name: team.name,
         iconEmoji: team.iconEmoji ?? null,
         discordRoleId: team.discordRoleId ?? null,
         sortOrder: team.sortOrder ?? 0,
      })),
      participants,
      settings: { maxSessionHours, maxDailyHours, minWeeklyHours },
      config: {
         ...(configRow || {}),
         websiteUrl: configRow?.websiteUrl || env.AUTH_URL || null,
      },
      missingUsers: extra.missingUsers,
   });
}

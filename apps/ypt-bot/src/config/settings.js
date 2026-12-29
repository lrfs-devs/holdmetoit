import { prisma } from "../db/client.js";
import { env } from "./env.js";
import { logger } from "../lib/logger.js";
import {
   MAX_CONTINUOUS_SESSION_SECONDS,
   MAX_COUNTED_DAILY_STUDY_SECONDS,
   MAX_DAILY_STUDY_SECONDS,
} from "./limits.js";

export const SETTINGS_ROW_ID = "default";
export const MAX_POSSIBLE_DAILY_SECONDS = 24 * 60 * 60; // 86400
export const DEFAULT_ENROLLMENT_REMINDER_LEAD_HOURS = 12;
export const DEFAULT_SOLO_MIN_WEEKLY_HOURS = 21;
const SETTINGS_CACHE_TTL_MS = 15_000;

let cachedSettings = null;
let cachedAt = 0;
let inflightRead = null;

function toNonNegInt(value, fallback, { min = 0, max = Infinity } = {}) {
   if (value === null || value === undefined || value === "") {
      return fallback;
   }
   const num = Math.floor(Number(value));
   if (!Number.isFinite(num)) {
      return fallback;
   }
   return Math.min(max, Math.max(min, num));
}

function normalizeGroupIds(value, fallback) {
   if (value === null || value === undefined) {
      return [...(fallback || [])];
   }

   const rawList = Array.isArray(value)
      ? value
      : typeof value === "string"
        ? value.split(",")
        : null;

   if (!rawList) {
      return [...(fallback || [])];
   }

   const seen = new Set();
   const normalized = [];
   for (const entry of rawList) {
      const id = String(entry ?? "").trim();
      if (id && !seen.has(id)) {
         seen.add(id);
         normalized.push(id);
      }
   }
   return normalized;
}

/**
 * Pure resolver merging DB override columns with env and code defaults.
 * Precedence: DB non-null override > environment variable > hardcoded default.
 *
 * @param {object|null|undefined} row
 * @param {object} [baseEnv=env]
 * @returns {{
 *   ingestEnabled: boolean,
 *   yptGroupIds: string[],
 *   pollIntervalSeconds: number,
 *   maxCountedDailyStudySeconds: number,
 *   maxDailyStudySeconds: number,
 *   maxContinuousSessionSeconds: number,
 *   capChallengeHoursAtTarget: boolean,
 *   cronLogRetentionDays: number,
 *   backupEnabled: boolean,
 *   backupCatchUpEnabled: boolean,
 *   backupCatchUpDelaySeconds: number,
 *   backupRetentionDays: number,
 *   backupPrefix: string,
 *   announcementsEnabled: boolean,
 *   announcementChannelId: string|null,
 *   updatedAt: Date|null,
 * }}
 */
export function mergeSettingsRow(row, baseEnv = env) {
   const envPoll = toNonNegInt(baseEnv.POLL_INTERVAL_IDLE_SEC, 30, { min: 1 });
   const envCronRetention = toNonNegInt(baseEnv.CRON_LOG_RETENTION_DAYS, 30, {
      min: 1,
   });
   const envBackupRetention = toNonNegInt(
      baseEnv.DATABASE_BACKUP_RETENTION_DAYS,
      30,
      { min: 1 }
   );
   const envPrefix =
      String(baseEnv.DATABASE_BACKUP_PREFIX || "backups").trim() || "backups";

   const maxDailyStudySeconds = toNonNegInt(
      row?.maxDailyStudySeconds,
      MAX_DAILY_STUDY_SECONDS,
      { min: 0, max: MAX_POSSIBLE_DAILY_SECONDS }
   );

   const maxCountedDailyStudySeconds = toNonNegInt(
      row?.maxCountedDailyStudySeconds,
      MAX_COUNTED_DAILY_STUDY_SECONDS,
      { min: 0, max: maxDailyStudySeconds }
   );

   const maxContinuousSessionSeconds = toNonNegInt(
      row?.maxContinuousSessionSeconds,
      MAX_CONTINUOUS_SESSION_SECONDS,
      { min: 0, max: MAX_POSSIBLE_DAILY_SECONDS }
   );

   const dbPrefix =
      typeof row?.backupPrefix === "string" ? row.backupPrefix.trim() : "";

   return {
      ingestEnabled:
         typeof row?.ingestEnabled === "boolean" ? row.ingestEnabled : true,
      yptGroupIds: normalizeGroupIds(row?.yptGroupIds, baseEnv.YPT_GROUP_IDS),
      pollIntervalSeconds: toNonNegInt(row?.pollIntervalSeconds, envPoll, {
         min: 1,
      }),
      maxCountedDailyStudySeconds,
      maxDailyStudySeconds,
      maxContinuousSessionSeconds,
      capChallengeHoursAtTarget:
         typeof row?.capChallengeHoursAtTarget === "boolean"
            ? row.capChallengeHoursAtTarget
            : true,
      cronLogRetentionDays: toNonNegInt(
         row?.cronLogRetentionDays,
         envCronRetention,
         { min: 1 }
      ),
      backupEnabled:
         typeof row?.backupEnabled === "boolean"
            ? row.backupEnabled
            : Boolean(baseEnv.DATABASE_BACKUP_ENABLED),
      backupCatchUpEnabled:
         typeof row?.backupCatchUpEnabled === "boolean"
            ? row.backupCatchUpEnabled
            : Boolean(baseEnv.DATABASE_BACKUP_CATCH_UP),
      backupCatchUpDelaySeconds: toNonNegInt(
         row?.backupCatchUpDelaySeconds,
         60,
         { min: 0 }
      ),
      backupRetentionDays: toNonNegInt(
         row?.backupRetentionDays,
         envBackupRetention,
         { min: 1 }
      ),
      backupPrefix: dbPrefix || envPrefix,
      announcementsEnabled:
         typeof row?.announcementsEnabled === "boolean"
            ? row.announcementsEnabled
            : true,
      announcementChannelId:
         (typeof row?.announcementChannelId === "string" &&
         row.announcementChannelId.trim()
            ? row.announcementChannelId.trim()
            : baseEnv.DISCORD_ANNOUNCEMENT_CHANNEL_ID) || null,
      enrollmentReminderLeadHours: toNonNegInt(
         row?.enrollmentReminderLeadHours,
         DEFAULT_ENROLLMENT_REMINDER_LEAD_HOURS,
         { min: 1, max: 168 }
      ),
      soloMinWeeklyHours: toNonNegInt(
         row?.soloMinWeeklyHours,
         DEFAULT_SOLO_MIN_WEEKLY_HOURS,
         { min: 0, max: 168 }
      ),
      updatedAt: row?.updatedAt ?? null,
   };
}

/**
 * Clears the in-process settings cache (used in tests).
 */
export function resetSettingsCache() {
   cachedSettings = null;
   cachedAt = 0;
   inflightRead = null;
}

/**
 * Loads the effective settings from DB, falling back safely to env/defaults.
 *
 * @param {{ db?: object, env?: object, forceRefresh?: boolean, log?: object }} [options]
 */
export async function getEffectiveSettings(options = {}) {
   const useCache = !options.db && !options.env;
   const db = options.db || prisma;
   const baseEnv = options.env || env;
   const log = options.log || logger;
   const now = Date.now();

   if (
      useCache &&
      !options.forceRefresh &&
      cachedSettings &&
      now - cachedAt < SETTINGS_CACHE_TTL_MS
   ) {
      return cachedSettings;
   }

   if (useCache && !options.forceRefresh && inflightRead) {
      return inflightRead;
   }

   const load = async () => {
      try {
         if (typeof db?.yptCronSettings?.findUnique !== "function") {
            return mergeSettingsRow(null, baseEnv);
         }
         const row = await db.yptCronSettings.findUnique({
            where: { id: SETTINGS_ROW_ID },
         });
         return mergeSettingsRow(row, baseEnv);
      } catch (error) {
         log.warn("ypt_settings_load_failed_using_fallback", {
            error: error?.message || String(error),
         });
         return mergeSettingsRow(null, baseEnv);
      }
   };

   if (!useCache) {
      return load();
   }

   inflightRead = load()
      .then((resolved) => {
         cachedSettings = resolved;
         cachedAt = Date.now();
         return resolved;
      })
      .finally(() => {
         inflightRead = null;
      });

   return inflightRead;
}

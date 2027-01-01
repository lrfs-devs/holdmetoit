import {
   DEFAULT_BACKUP_CATCH_UP_DELAY_SECONDS,
   DEFAULT_BACKUP_PREFIX,
   DEFAULT_BACKUP_RETENTION_DAYS,
   DEFAULT_CONTINUOUS_SESSION_SECONDS,
   DEFAULT_CRON_LOG_RETENTION_DAYS,
   DEFAULT_ENROLLMENT_REMINDER_LEAD_HOURS,
   DEFAULT_POLL_INTERVAL_SECONDS,
   DEFAULT_SOLO_MIN_WEEKLY_HOURS,
   MAX_COUNTED_DAILY_STUDY_SECONDS,
   MAX_DAILY_LOG_SECONDS,
   MAX_POSSIBLE_DAILY_SECONDS,
   MAX_WEEKLY_TARGET_BOUND_SECONDS,
   MAX_WEEKLY_TARGET_SECONDS,
   MIN_WEEKLY_TARGET_SECONDS,
   SECONDS_PER_COIN,
} from "./ypt-settings.schema";
import {
   YPT_SETTING_FIELDS,
   type EffectiveYptSettings,
   type SettingSource,
   type YptSettingField,
   type YptSettingsOverrides,
   type YptSettingsSources,
} from "./ypt-settings.types";

export interface RawYptSettingsRow {
   ingestEnabled?: boolean | null;
   yptGroupIds?: unknown;
   pollIntervalSeconds?: number | null;
   maxCountedDailyStudySeconds?: number | null;
   maxDailyStudySeconds?: number | null;
   maxContinuousSessionSeconds?: number | null;
   cronLogRetentionDays?: number | null;
   backupEnabled?: boolean | null;
   backupCatchUpEnabled?: boolean | null;
   backupCatchUpDelaySeconds?: number | null;
   backupRetentionDays?: number | null;
   backupPrefix?: string | null;
   coinSecondsPerCoin?: number | null;
   minWeeklyTargetSeconds?: number | null;
   maxWeeklyTargetSeconds?: number | null;
   capChallengeHoursAtTarget?: boolean | null;
   enrollmentReminderLeadHours?: number | null;
   soloMinWeeklyHours?: number | null;
   wrappedDisclosureAt?: Date | string | null;
}

export interface YptSettingsEnvFallbacks {
   YPT_GROUP_IDS?: string;
}

/**
 * Parses comma-separated group IDs into a unique, trimmed string array.
 */
export function parseYptGroupIdsList(input: unknown): string[] | null {
   if (input === null || input === undefined) {
      return null;
   }

   const raw = Array.isArray(input)
      ? input
      : typeof input === "string"
        ? input.split(",")
        : null;

   if (!raw) return null;

   const seen = new Set<string>();
   const out: string[] = [];
   for (const item of raw) {
      const id = String(item ?? "").trim();
      if (id && !seen.has(id)) {
         seen.add(id);
         out.push(id);
      }
   }
   return out;
}

function clampInt(
   value: number | null | undefined,
   fallback: number,
   min: number,
   max: number
): number {
   if (value === null || value === undefined || !Number.isFinite(value)) {
      return fallback;
   }
   return Math.min(max, Math.max(min, Math.floor(value)));
}

/**
 * Pure resolver computing fallback values, explicit DB overrides, effective values,
 * and per-field provenance (Law L7 — zero DB or framework imports).
 */
export function resolveYptSettings(
   row: RawYptSettingsRow | null | undefined,
   envFallbacks: YptSettingsEnvFallbacks = {}
): {
   effective: EffectiveYptSettings;
   overrides: YptSettingsOverrides;
   fallbacks: EffectiveYptSettings;
   sources: YptSettingsSources;
} {
   const envGroupIds = parseYptGroupIdsList(envFallbacks.YPT_GROUP_IDS) ?? [];
   const hasEnvGroups = Boolean(envFallbacks.YPT_GROUP_IDS?.trim());

   const fallbacks: EffectiveYptSettings = {
      ingestEnabled: true,
      yptGroupIds: envGroupIds,
      pollIntervalSeconds: DEFAULT_POLL_INTERVAL_SECONDS,
      maxCountedDailyStudySeconds: MAX_COUNTED_DAILY_STUDY_SECONDS,
      maxDailyStudySeconds: MAX_DAILY_LOG_SECONDS,
      maxContinuousSessionSeconds: DEFAULT_CONTINUOUS_SESSION_SECONDS,
      cronLogRetentionDays: DEFAULT_CRON_LOG_RETENTION_DAYS,
      backupEnabled: false,
      backupCatchUpEnabled: true,
      backupCatchUpDelaySeconds: DEFAULT_BACKUP_CATCH_UP_DELAY_SECONDS,
      backupRetentionDays: DEFAULT_BACKUP_RETENTION_DAYS,
      backupPrefix: DEFAULT_BACKUP_PREFIX,
      coinSecondsPerCoin: SECONDS_PER_COIN,
      minWeeklyTargetSeconds: MIN_WEEKLY_TARGET_SECONDS,
      maxWeeklyTargetSeconds: MAX_WEEKLY_TARGET_SECONDS,
      capChallengeHoursAtTarget: true,
      enrollmentReminderLeadHours: DEFAULT_ENROLLMENT_REMINDER_LEAD_HOURS,
      soloMinWeeklyHours: DEFAULT_SOLO_MIN_WEEKLY_HOURS,
      wrappedDisclosureAt: null,
   };

   const dbGroups = parseYptGroupIdsList(row?.yptGroupIds);
   const dbPrefix =
      typeof row?.backupPrefix === "string" && row.backupPrefix.trim() !== ""
         ? row.backupPrefix.trim()
         : null;

   const overrides: YptSettingsOverrides = {
      ingestEnabled:
         typeof row?.ingestEnabled === "boolean" ? row.ingestEnabled : null,
      yptGroupIds: dbGroups,
      pollIntervalSeconds:
         typeof row?.pollIntervalSeconds === "number"
            ? row.pollIntervalSeconds
            : null,
      maxCountedDailyStudySeconds:
         typeof row?.maxCountedDailyStudySeconds === "number"
            ? row.maxCountedDailyStudySeconds
            : null,
      maxDailyStudySeconds:
         typeof row?.maxDailyStudySeconds === "number"
            ? row.maxDailyStudySeconds
            : null,
      maxContinuousSessionSeconds:
         typeof row?.maxContinuousSessionSeconds === "number"
            ? row.maxContinuousSessionSeconds
            : null,
      cronLogRetentionDays:
         typeof row?.cronLogRetentionDays === "number"
            ? row.cronLogRetentionDays
            : null,
      backupEnabled:
         typeof row?.backupEnabled === "boolean" ? row.backupEnabled : null,
      backupCatchUpEnabled:
         typeof row?.backupCatchUpEnabled === "boolean"
            ? row.backupCatchUpEnabled
            : null,
      backupCatchUpDelaySeconds:
         typeof row?.backupCatchUpDelaySeconds === "number"
            ? row.backupCatchUpDelaySeconds
            : null,
      backupRetentionDays:
         typeof row?.backupRetentionDays === "number"
            ? row.backupRetentionDays
            : null,
      backupPrefix: dbPrefix,
      coinSecondsPerCoin:
         typeof row?.coinSecondsPerCoin === "number"
            ? row.coinSecondsPerCoin
            : null,
      minWeeklyTargetSeconds:
         typeof row?.minWeeklyTargetSeconds === "number"
            ? row.minWeeklyTargetSeconds
            : null,
      maxWeeklyTargetSeconds:
         typeof row?.maxWeeklyTargetSeconds === "number"
            ? row.maxWeeklyTargetSeconds
            : null,
      capChallengeHoursAtTarget:
         typeof row?.capChallengeHoursAtTarget === "boolean"
            ? row.capChallengeHoursAtTarget
            : null,
      enrollmentReminderLeadHours:
         typeof row?.enrollmentReminderLeadHours === "number"
            ? row.enrollmentReminderLeadHours
            : null,
      soloMinWeeklyHours:
         typeof row?.soloMinWeeklyHours === "number"
            ? row.soloMinWeeklyHours
            : null,
      wrappedDisclosureAt:
         row?.wrappedDisclosureAt instanceof Date
            ? row.wrappedDisclosureAt.toISOString()
            : null,
   };

   const maxDailyStudySeconds = clampInt(
      overrides.maxDailyStudySeconds,
      fallbacks.maxDailyStudySeconds,
      3_600,
      MAX_POSSIBLE_DAILY_SECONDS
   );

   const maxCountedDailyStudySeconds = clampInt(
      overrides.maxCountedDailyStudySeconds,
      fallbacks.maxCountedDailyStudySeconds,
      3_600,
      maxDailyStudySeconds
   );

   const maxWeeklyTargetSeconds = clampInt(
      overrides.maxWeeklyTargetSeconds,
      fallbacks.maxWeeklyTargetSeconds,
      3_600,
      MAX_WEEKLY_TARGET_BOUND_SECONDS
   );

   const minWeeklyTargetSeconds = clampInt(
      overrides.minWeeklyTargetSeconds,
      fallbacks.minWeeklyTargetSeconds,
      60,
      maxWeeklyTargetSeconds
   );

   const effective: EffectiveYptSettings = {
      ingestEnabled: overrides.ingestEnabled ?? fallbacks.ingestEnabled,
      yptGroupIds: overrides.yptGroupIds ?? fallbacks.yptGroupIds,
      pollIntervalSeconds: clampInt(
         overrides.pollIntervalSeconds,
         fallbacks.pollIntervalSeconds,
         5,
         MAX_POSSIBLE_DAILY_SECONDS
      ),
      maxCountedDailyStudySeconds,
      maxDailyStudySeconds,
      maxContinuousSessionSeconds: clampInt(
         overrides.maxContinuousSessionSeconds,
         fallbacks.maxContinuousSessionSeconds,
         60,
         MAX_POSSIBLE_DAILY_SECONDS
      ),
      cronLogRetentionDays: clampInt(
         overrides.cronLogRetentionDays,
         fallbacks.cronLogRetentionDays,
         1,
         3650
      ),
      backupEnabled: overrides.backupEnabled ?? fallbacks.backupEnabled,
      backupCatchUpEnabled:
         overrides.backupCatchUpEnabled ?? fallbacks.backupCatchUpEnabled,
      backupCatchUpDelaySeconds: clampInt(
         overrides.backupCatchUpDelaySeconds,
         fallbacks.backupCatchUpDelaySeconds,
         0,
         3600
      ),
      backupRetentionDays: clampInt(
         overrides.backupRetentionDays,
         fallbacks.backupRetentionDays,
         1,
         3650
      ),
      backupPrefix: overrides.backupPrefix ?? fallbacks.backupPrefix,
      coinSecondsPerCoin: clampInt(
         overrides.coinSecondsPerCoin,
         fallbacks.coinSecondsPerCoin,
         1,
         3_600
      ),
      minWeeklyTargetSeconds,
      maxWeeklyTargetSeconds,
      capChallengeHoursAtTarget:
         overrides.capChallengeHoursAtTarget ??
         fallbacks.capChallengeHoursAtTarget,
      enrollmentReminderLeadHours: clampInt(
         overrides.enrollmentReminderLeadHours,
         fallbacks.enrollmentReminderLeadHours,
         1,
         168
      ),
      soloMinWeeklyHours: clampInt(
         overrides.soloMinWeeklyHours,
         fallbacks.soloMinWeeklyHours,
         0,
         168
      ),
      wrappedDisclosureAt:
         overrides.wrappedDisclosureAt ?? fallbacks.wrappedDisclosureAt,
   };

   const resolveSource = (field: YptSettingField): SettingSource => {
      if (overrides[field] !== null) return "DB_OVERRIDE";
      if (field === "yptGroupIds" && hasEnvGroups) return "ENV";
      return "DEFAULT";
   };

   const sources: YptSettingsSources = {
      ingestEnabled: resolveSource("ingestEnabled"),
      yptGroupIds: resolveSource("yptGroupIds"),
      pollIntervalSeconds: resolveSource("pollIntervalSeconds"),
      maxCountedDailyStudySeconds: resolveSource("maxCountedDailyStudySeconds"),
      maxDailyStudySeconds: resolveSource("maxDailyStudySeconds"),
      maxContinuousSessionSeconds: resolveSource("maxContinuousSessionSeconds"),
      cronLogRetentionDays: resolveSource("cronLogRetentionDays"),
      backupEnabled: resolveSource("backupEnabled"),
      backupCatchUpEnabled: resolveSource("backupCatchUpEnabled"),
      backupCatchUpDelaySeconds: resolveSource("backupCatchUpDelaySeconds"),
      backupRetentionDays: resolveSource("backupRetentionDays"),
      backupPrefix: resolveSource("backupPrefix"),
      coinSecondsPerCoin: resolveSource("coinSecondsPerCoin"),
      minWeeklyTargetSeconds: resolveSource("minWeeklyTargetSeconds"),
      maxWeeklyTargetSeconds: resolveSource("maxWeeklyTargetSeconds"),
      capChallengeHoursAtTarget: resolveSource("capChallengeHoursAtTarget"),
      enrollmentReminderLeadHours: resolveSource("enrollmentReminderLeadHours"),
      soloMinWeeklyHours: resolveSource("soloMinWeeklyHours"),
      wrappedDisclosureAt: resolveSource("wrappedDisclosureAt"),
   };

   return { effective, overrides, fallbacks, sources };
}

/**
 * Returns a partial payload containing only the fields where `draft` differs from `baseline`
 * so untouched settings stay NULL in the database and continue inheriting env/defaults.
 */
export function buildDirtyYptSettingsPatch(
   baseline: EffectiveYptSettings,
   draft: EffectiveYptSettings
): Partial<EffectiveYptSettings> {
   const patch: Partial<EffectiveYptSettings> = {};

   for (const field of YPT_SETTING_FIELDS) {
      const baseVal = baseline[field];
      const nextVal = draft[field];

      if (Array.isArray(baseVal) && Array.isArray(nextVal)) {
         const same =
            baseVal.length === nextVal.length &&
            baseVal.every((v, idx) => v === nextVal[idx]);
         if (!same) {
            patch.yptGroupIds = nextVal;
         }
         continue;
      }

      if (baseVal !== nextVal) {
         (patch as Record<string, unknown>)[field] = nextVal;
      }
   }

   return patch;
}

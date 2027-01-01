export type SettingSource = "DB_OVERRIDE" | "ENV" | "DEFAULT";

export const YPT_SETTING_FIELDS = [
   "ingestEnabled",
   "yptGroupIds",
   "pollIntervalSeconds",
   "maxCountedDailyStudySeconds",
   "maxDailyStudySeconds",
   "maxContinuousSessionSeconds",
   "cronLogRetentionDays",
   "backupEnabled",
   "backupCatchUpEnabled",
   "backupCatchUpDelaySeconds",
   "backupRetentionDays",
   "backupPrefix",
   "coinSecondsPerCoin",
   "minWeeklyTargetSeconds",
   "maxWeeklyTargetSeconds",
   "capChallengeHoursAtTarget",
   "enrollmentReminderLeadHours",
   "soloMinWeeklyHours",
   "wrappedDisclosureAt",
] as const;

export type YptSettingField = (typeof YPT_SETTING_FIELDS)[number];

export interface EffectiveYptSettings {
   ingestEnabled: boolean;
   yptGroupIds: string[];
   pollIntervalSeconds: number;
   maxCountedDailyStudySeconds: number;
   maxDailyStudySeconds: number;
   maxContinuousSessionSeconds: number;
   cronLogRetentionDays: number;
   backupEnabled: boolean;
   backupCatchUpEnabled: boolean;
   backupCatchUpDelaySeconds: number;
   backupRetentionDays: number;
   backupPrefix: string;
   coinSecondsPerCoin: number;
   minWeeklyTargetSeconds: number;
   maxWeeklyTargetSeconds: number;
   capChallengeHoursAtTarget: boolean;
   enrollmentReminderLeadHours: number;
   soloMinWeeklyHours: number;
   wrappedDisclosureAt: string | null;
}

export interface YptSettingsOverrides {
   ingestEnabled: boolean | null;
   yptGroupIds: string[] | null;
   pollIntervalSeconds: number | null;
   maxCountedDailyStudySeconds: number | null;
   maxDailyStudySeconds: number | null;
   maxContinuousSessionSeconds: number | null;
   cronLogRetentionDays: number | null;
   backupEnabled: boolean | null;
   backupCatchUpEnabled: boolean | null;
   backupCatchUpDelaySeconds: number | null;
   backupRetentionDays: number | null;
   backupPrefix: string | null;
   coinSecondsPerCoin: number | null;
   minWeeklyTargetSeconds: number | null;
   maxWeeklyTargetSeconds: number | null;
   capChallengeHoursAtTarget: boolean | null;
   enrollmentReminderLeadHours: number | null;
   soloMinWeeklyHours: number | null;
   wrappedDisclosureAt: string | null;
}

export type YptSettingsSources = Record<YptSettingField, SettingSource>;

export interface YptSettingsViewModel {
   effective: EffectiveYptSettings;
   overrides: YptSettingsOverrides;
   fallbacks: EffectiveYptSettings;
   sources: YptSettingsSources;
   updatedAt: string | null;
   updatedBy: {
      id: string;
      username: string | null;
      displayName: string | null;
   } | null;
}

export interface YptJoinedGroupSummary {
   id: string;
   name: string;
   category: string | null;
   owner: string | null;
   role: string;
   memberCount: number;
   maxCapacity: number;
   isPrivate: boolean;
}

export interface YptSearchGroupSummary {
   id: string;
   name: string;
   description: string | null;
   category: string | null;
   owner: string | null;
   memberCount: number;
   maxCapacity: number;
   isPrivate: boolean;
   hasCam: boolean;
   joinType: "DIRECT" | "APPROVAL";
   isJoined: boolean;
}

export type YptSettingsActionResult<T> =
   { ok: true; data: T } | { ok: false; code: string; message: string };

export interface YptSettingsAuditLogEntry {
   id: string;
   actionType: string;
   actorId: string | null;
   actorUsername: string;
   actorDisplayName: string | null;
   actorImage: string | null;
   previousValue: Record<string, unknown> | null;
   newValue: Record<string, unknown> | null;
   auditReason: string | null;
   createdAt: string;
}

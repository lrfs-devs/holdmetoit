import { z } from "zod";
import {
   MAX_COUNTED_DAILY_STUDY_SECONDS,
   MAX_DAILY_LOG_SECONDS,
} from "@/features/study-logs/domain/duration";
import { YPT_SETTING_FIELDS } from "./ypt-settings.types";

export const DEFAULT_CONTINUOUS_SESSION_SECONDS = 4 * 3_600; // 14,400 (4h)
export const MAX_POSSIBLE_DAILY_SECONDS = 24 * 3_600; // 86,400 (24h)
export const DEFAULT_POLL_INTERVAL_SECONDS = 30;
export const DEFAULT_CRON_LOG_RETENTION_DAYS = 30;
export const DEFAULT_BACKUP_CATCH_UP_DELAY_SECONDS = 60;
export const DEFAULT_BACKUP_RETENTION_DAYS = 30;
export const DEFAULT_BACKUP_PREFIX = "backups";

export const yptGroupIdSchema = z
   .string()
   .trim()
   .regex(/^\d+$/, "Group ID must be numeric.");

export const updateYptSettingsSchema = z
   .object({
      ingestEnabled: z.boolean().nullable().optional(),
      yptGroupIds: z.array(yptGroupIdSchema).max(50).nullable().optional(),
      pollIntervalSeconds: z
         .number()
         .int()
         .min(5, "Poll interval must be at least 5 seconds.")
         .max(86_400, "Poll interval cannot exceed 24 hours.")
         .nullable()
         .optional(),
      maxCountedDailyStudySeconds: z
         .number()
         .int()
         .min(
            3_600,
            "Daily leaderboard limit must be at least 1 hour (3,600s)."
         )
         .max(
            MAX_POSSIBLE_DAILY_SECONDS,
            "Daily leaderboard limit cannot exceed 24 hours (86,400s)."
         )
         .nullable()
         .optional(),
      maxDailyStudySeconds: z
         .number()
         .int()
         .min(3_600, "Daily max log limit must be at least 1 hour (3,600s).")
         .max(
            MAX_POSSIBLE_DAILY_SECONDS,
            "Daily max log limit cannot exceed 24 hours (86,400s)."
         )
         .nullable()
         .optional(),
      maxContinuousSessionSeconds: z
         .number()
         .int()
         .min(60, "Continuous session cap must be at least 60 seconds.")
         .max(
            MAX_POSSIBLE_DAILY_SECONDS,
            "Continuous session cap cannot exceed 24 hours (86,400s)."
         )
         .nullable()
         .optional(),
      cronLogRetentionDays: z
         .number()
         .int()
         .min(1, "Cron log retention must be at least 1 day.")
         .max(3650, "Cron log retention cannot exceed 3650 days.")
         .nullable()
         .optional(),
      backupEnabled: z.boolean().nullable().optional(),
      backupCatchUpEnabled: z.boolean().nullable().optional(),
      backupCatchUpDelaySeconds: z
         .number()
         .int()
         .min(0, "Catch-up delay cannot be negative.")
         .max(3600, "Catch-up delay cannot exceed 3600 seconds.")
         .nullable()
         .optional(),
      backupRetentionDays: z
         .number()
         .int()
         .min(1, "Backup retention must be at least 1 day.")
         .max(3650, "Backup retention cannot exceed 3650 days.")
         .nullable()
         .optional(),
      backupPrefix: z
         .string()
         .trim()
         .min(1, "Backup prefix cannot be empty.")
         .max(128, "Backup prefix cannot exceed 128 characters.")
         .regex(
            /^[a-zA-Z0-9/_-]+$/,
            "Backup prefix may only contain letters, numbers, /, _, and -."
         )
         .nullable()
         .optional(),
   })
   .refine(
      (data) => {
         const counted =
            data.maxCountedDailyStudySeconds ?? MAX_COUNTED_DAILY_STUDY_SECONDS;
         const rawMax = data.maxDailyStudySeconds ?? MAX_DAILY_LOG_SECONDS;
         return counted <= rawMax;
      },
      {
         message:
            "Daily leaderboard limit cannot exceed the full daily max log limit.",
         path: ["maxCountedDailyStudySeconds"],
      }
   );

export type UpdateYptSettingsInput = z.infer<typeof updateYptSettingsSchema>;

export const resetYptSettingFieldSchema = z.object({
   field: z.enum(YPT_SETTING_FIELDS),
});

export const searchYptGroupsSchema = z.object({
   query: z.string().trim().min(1, "Enter a group name or ID.").max(100),
});

export const joinYptGroupSchema = z.object({
   groupId: yptGroupIdSchema,
   password: z.string().max(64).optional(),
   answers: z.array(z.string().trim().min(1).max(300)).max(10).optional(),
   addToPolling: z.boolean().default(true),
});

export { MAX_COUNTED_DAILY_STUDY_SECONDS, MAX_DAILY_LOG_SECONDS };

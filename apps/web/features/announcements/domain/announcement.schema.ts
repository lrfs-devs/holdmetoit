import { z } from "zod";
import type { AnnouncementKindValue } from "./announcement.types";

export const ANNOUNCEMENT_KIND_VALUES = [
   "CHALLENGE_CREATED",
   "TEAM_FORMATION_DONE",
   "CHALLENGE_STARTED",
   "CHALLENGE_ENDED",
   "ENROLLMENT_REMINDER",
] as const satisfies readonly AnnouncementKindValue[];

export const announcementKindSchema = z.enum(ANNOUNCEMENT_KIND_VALUES);

/** Challenge format the template targets; null means every format. */
export const announcementFormatSchema = z
   .enum(["SOLOS", "DUOS", "TEAM_VS_TEAM"])
   .nullable()
   .optional();

/** Discord snowflake channel id. */
export const announcementChannelIdSchema = z
   .string()
   .trim()
   .regex(
      /^\d{17,20}$/,
      "Channel ID must be a Discord snowflake (17-20 digits)."
   );

export const ANNOUNCEMENT_TITLE_MAX = 256;
export const ANNOUNCEMENT_BODY_MAX = 8000;

export const saveAnnouncementTemplateSchema = z.object({
   kind: announcementKindSchema,
   format: announcementFormatSchema,
   title: z
      .string()
      .trim()
      .min(1, "Title is required.")
      .max(
         ANNOUNCEMENT_TITLE_MAX,
         `Title cannot exceed ${ANNOUNCEMENT_TITLE_MAX} characters.`
      ),
   body: z
      .string()
      .trim()
      .min(1, "Message body is required.")
      .max(
         ANNOUNCEMENT_BODY_MAX,
         `Message body cannot exceed ${ANNOUNCEMENT_BODY_MAX} characters.`
      ),
   channelId: announcementChannelIdSchema.nullable().optional(),
   enabled: z.boolean().optional(),
});

export type SaveAnnouncementTemplateInput = z.infer<
   typeof saveAnnouncementTemplateSchema
>;

export const saveAnnouncementScheduleSchema = z.object({
   enabled: z.boolean().optional(),
   createdLeadSec: z
      .number()
      .int()
      .min(-86_400)
      .max(604_800)
      .nullable()
      .optional(),
   teamFormationSec: z.number().int().min(0).max(604_800).nullable().optional(),
   startedOffsetSec: z
      .number()
      .int()
      .min(-604_800)
      .max(604_800)
      .nullable()
      .optional(),
   endedOffsetSec: z
      .number()
      .int()
      .min(-604_800)
      .max(604_800)
      .nullable()
      .optional(),
});

export type SaveAnnouncementScheduleInput = z.infer<
   typeof saveAnnouncementScheduleSchema
>;

export const previewAnnouncementSchema = z.object({
   title: z.string().trim().min(1).max(ANNOUNCEMENT_TITLE_MAX),
   body: z.string().trim().min(1).max(ANNOUNCEMENT_BODY_MAX),
});

export const testAnnouncementSchema = z.object({
   channelId: announcementChannelIdSchema,
   title: z.string().trim().min(1).max(ANNOUNCEMENT_TITLE_MAX),
   body: z.string().trim().min(1).max(ANNOUNCEMENT_BODY_MAX),
});

export const requeueAnnouncementSchema = z.object({
   outboxId: z.string().trim().min(1),
});

const nullableSnowflakeSchema = z
   .string()
   .trim()
   .nullable()
   .optional()
   .transform((value) => (value ? value : null))
   .refine(
      (value) => value === null || /^\d{17,20}$/.test(value),
      "Must be a Discord snowflake (17-20 digits)."
   );

const nullableUrlSchema = z
   .string()
   .trim()
   .max(256, "URL cannot exceed 256 characters.")
   .nullable()
   .optional()
   .transform((value) => (value ? value : null))
   .refine((value) => {
      if (value === null) return true;
      try {
         const url = new URL(value);
         return url.protocol === "http:" || url.protocol === "https:";
      } catch {
         return false;
      }
   }, "Must be a valid http(s) URL.");

const nullableTextSchema = (max: number) =>
   z
      .string()
      .trim()
      .max(max, `Text cannot exceed ${max} characters.`)
      .nullable()
      .optional()
      .transform((value) => (value ? value : null));

export const saveAnnouncementConfigSchema = z.object({
   websiteUrl: nullableUrlSchema,
   yptGroupLink: nullableUrlSchema,
   registrationFormLink: nullableUrlSchema,
   discordEventLink: nullableUrlSchema,
   pingRoleId: nullableSnowflakeSchema,
   participantRoleId: nullableSnowflakeSchema,
   rewardRoleId: nullableSnowflakeSchema,
   winnerRoleId: nullableSnowflakeSchema,
   loserRoleId: nullableSnowflakeSchema,
   accountabilityChannelId: nullableSnowflakeSchema,
   weeklyTodoChannelId: nullableSnowflakeSchema,
   dailyTodoChannelId: nullableSnowflakeSchema,
   gloryGardenChannelId: nullableSnowflakeSchema,
   reflectionThreadId: nullableSnowflakeSchema,
   stakesLine: nullableTextSchema(1000),
   punishmentPreviewLine: nullableTextSchema(1000),
   resultsStakesBlock: nullableTextSchema(2000),
   consistencyShoutout: nullableTextSchema(1000),
   movieNightLine: nullableTextSchema(1000),
   emojiOrNameStep: nullableTextSchema(1000),
});

export type SaveAnnouncementConfigInput = z.infer<
   typeof saveAnnouncementConfigSchema
>;

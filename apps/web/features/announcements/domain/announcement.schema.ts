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

export const setAnnouncementKindEnabledSchema = z.object({
   kind: announcementKindSchema,
   enabled: z.boolean(),
});

export type SetAnnouncementKindEnabledInput = z.infer<
   typeof setAnnouncementKindEnabledSchema
>;

export const setAnnouncementsEnabledSchema = z.object({
   enabled: z.boolean(),
});

export type SetAnnouncementsEnabledInput = z.infer<
   typeof setAnnouncementsEnabledSchema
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
   enrollmentReminderLeadHours: z.number().int().min(1).max(168).optional(),
});

export type SaveAnnouncementScheduleInput = z.infer<
   typeof saveAnnouncementScheduleSchema
>;

export const previewAnnouncementSchema = z.object({
   kind: announcementKindSchema.default("CHALLENGE_STARTED"),
   format: announcementFormatSchema,
   title: z.string().trim().min(1).max(ANNOUNCEMENT_TITLE_MAX),
   body: z.string().trim().min(1).max(ANNOUNCEMENT_BODY_MAX),
});

export const testAnnouncementSchema = z.object({
   kind: announcementKindSchema.default("CHALLENGE_STARTED"),
   format: announcementFormatSchema,
   title: z.string().trim().min(1).max(ANNOUNCEMENT_TITLE_MAX),
   body: z.string().trim().min(1).max(ANNOUNCEMENT_BODY_MAX),
});

export const requeueAnnouncementSchema = z.object({
   outboxId: z.string().trim().min(1),
});

export const saveAnnouncementSetupSchema = z.object({
   channelId: announcementChannelIdSchema.nullable(),
});

export type SaveAnnouncementSetupInput = z.infer<
   typeof saveAnnouncementSetupSchema
>;

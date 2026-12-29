import { Prisma } from "@prisma/client";
import { prisma } from "@/core/db";
import { getServerEnv } from "@/core/env/server";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import {
   ANNOUNCEMENT_PAYLOAD_VERSION,
   buildAnnouncementAllowedMentions,
   buildAnnouncementMessages,
   extractEmojiShortcodes,
   renderAnnouncementTemplate,
   replaceEmojiShortcodes,
   requestDiscord,
   sendChannelMessage,
} from "@holdmetoit/discord";
import { getDefaultAnnouncementTemplate } from "../domain/announcement-templates";
import {
   isAnnouncementEnabled,
   pickAnnouncementTemplate,
} from "../domain/announcement-resolution";
import type {
   SaveAnnouncementConfigInput,
   SaveAnnouncementScheduleInput,
   SaveAnnouncementTemplateInput,
} from "../domain/announcement.schema";
import type {
   AnnouncementAdminView,
   AnnouncementConfigView,
   AnnouncementKindValue,
   AnnouncementOutboxRowView,
   AnnouncementScheduleView,
   AnnouncementTemplateView,
} from "../domain/announcement.types";

export const ANNOUNCEMENT_SCHEDULE_ID = "default";
export const ANNOUNCEMENT_CONFIG_ID = "default";
const OUTBOX_PAGE_SIZE = 25;

export interface AnnouncementActor {
   id: string;
   username: string;
   displayName?: string | null;
}

interface TemplateRow {
   id: string;
   kind: AnnouncementKindValue;
   format?: "SOLOS" | "DUOS" | "TEAM_VS_TEAM" | null;
   challengeId: string | null;
   enabled: boolean;
   channelId: string | null;
   title: string;
   body: string;
   color: string | null;
   updatedAt: Date;
   updatedBy?: {
      id: string;
      username: string | null;
      displayName: string | null;
   } | null;
}

function toTemplateView(row: TemplateRow): AnnouncementTemplateView {
   return {
      id: row.id,
      kind: row.kind,
      format: row.format ?? null,
      challengeId: row.challengeId,
      enabled: row.enabled,
      channelId: row.channelId,
      title: row.title,
      body: row.body,
      color: row.color,
      updatedAt: row.updatedAt.toISOString(),
      updatedBy: row.updatedBy ?? null,
   };
}

const DEFAULT_SCHEDULE: AnnouncementScheduleView = {
   enabled: true,
   createdLeadSec: null,
   teamFormationSec: null,
   startedOffsetSec: null,
   endedOffsetSec: null,
   updatedAt: null,
};

interface AnnouncementSettingsRow {
   websiteUrl: string | null;
   yptGroupLink: string | null;
   registrationFormLink: string | null;
   discordEventLink: string | null;
   pingRoleId: string | null;
   participantRoleId: string | null;
   rewardRoleId: string | null;
   winnerRoleId: string | null;
   loserRoleId: string | null;
   accountabilityChannelId: string | null;
   weeklyTodoChannelId: string | null;
   dailyTodoChannelId: string | null;
   gloryGardenChannelId: string | null;
   reflectionThreadId: string | null;
   stakesLine: string | null;
   punishmentPreviewLine: string | null;
   resultsStakesBlock: string | null;
   consistencyShoutout: string | null;
   movieNightLine: string | null;
   emojiOrNameStep: string | null;
}

function toConfigView(
   row: AnnouncementSettingsRow | null | undefined
): AnnouncementConfigView {
   return {
      websiteUrl: row?.websiteUrl ?? null,
      yptGroupLink: row?.yptGroupLink ?? null,
      registrationFormLink: row?.registrationFormLink ?? null,
      discordEventLink: row?.discordEventLink ?? null,
      pingRoleId: row?.pingRoleId ?? null,
      participantRoleId: row?.participantRoleId ?? null,
      rewardRoleId: row?.rewardRoleId ?? null,
      winnerRoleId: row?.winnerRoleId ?? null,
      loserRoleId: row?.loserRoleId ?? null,
      accountabilityChannelId: row?.accountabilityChannelId ?? null,
      weeklyTodoChannelId: row?.weeklyTodoChannelId ?? null,
      dailyTodoChannelId: row?.dailyTodoChannelId ?? null,
      gloryGardenChannelId: row?.gloryGardenChannelId ?? null,
      reflectionThreadId: row?.reflectionThreadId ?? null,
      stakesLine: row?.stakesLine ?? null,
      punishmentPreviewLine: row?.punishmentPreviewLine ?? null,
      resultsStakesBlock: row?.resultsStakesBlock ?? null,
      consistencyShoutout: row?.consistencyShoutout ?? null,
      movieNightLine: row?.movieNightLine ?? null,
      emojiOrNameStep: row?.emojiOrNameStep ?? null,
   };
}

/**
 * Loads everything the admin announcements page renders: global templates,
 * scheduler offsets, delivery-level settings, placeholder config and the recent outbox.
 */
export async function getAnnouncementAdminView(): Promise<AnnouncementAdminView> {
   const [templates, schedule, settings, outbox, configRow] = await Promise.all(
      [
         prisma.announcementTemplate.findMany({
            where: { challengeId: null },
            include: {
               updatedBy: {
                  select: { id: true, username: true, displayName: true },
               },
            },
         }),
         prisma.announcementSchedule.findUnique({
            where: { id: ANNOUNCEMENT_SCHEDULE_ID },
         }),
         prisma.yptCronSettings.findUnique({
            where: { id: "default" },
            select: { announcementChannelId: true, announcementsEnabled: true },
         }),
         prisma.announcementOutbox.findMany({
            orderBy: { createdAt: "desc" },
            take: OUTBOX_PAGE_SIZE,
         }),
         prisma.announcementSettings.findUnique({
            where: { id: ANNOUNCEMENT_CONFIG_ID },
         }),
      ]
   );

   return {
      templates: templates.map((row) => toTemplateView(row as TemplateRow)),
      schedule: schedule
         ? {
              enabled: schedule.enabled,
              createdLeadSec: schedule.createdLeadSec,
              teamFormationSec: schedule.teamFormationSec,
              startedOffsetSec: schedule.startedOffsetSec,
              endedOffsetSec: schedule.endedOffsetSec,
              updatedAt: schedule.updatedAt.toISOString(),
           }
         : DEFAULT_SCHEDULE,
      settings: {
         channelId: settings?.announcementChannelId ?? null,
         enabled: settings?.announcementsEnabled ?? true,
      },
      config: toConfigView(configRow),
      outbox: outbox.map((row): AnnouncementOutboxRowView => ({
         id: row.id,
         kind: row.kind as AnnouncementKindValue,
         challengeId: row.challengeId,
         channelId: row.channelId,
         status: row.status as AnnouncementOutboxRowView["status"],
         attempts: row.attempts,
         lastError: row.lastError,
         dedupeKey: row.dedupeKey,
         sentAt: row.sentAt?.toISOString() ?? null,
         messageId: row.messageId,
         createdAt: row.createdAt.toISOString(),
      })),
   };
}

/** Returns the singleton announcement placeholder config (nulls when unset). */
export async function getAnnouncementConfig(): Promise<AnnouncementConfigView> {
   const row = await prisma.announcementSettings.findUnique({
      where: { id: ANNOUNCEMENT_CONFIG_ID },
   });
   return toConfigView(row);
}

/**
 * Upserts the singleton announcement placeholder config and audits the change.
 */
export async function saveAnnouncementConfig(
   input: SaveAnnouncementConfigInput,
   actor: AnnouncementActor
): Promise<void> {
   const data = {
      websiteUrl: input.websiteUrl ?? null,
      yptGroupLink: input.yptGroupLink ?? null,
      registrationFormLink: input.registrationFormLink ?? null,
      discordEventLink: input.discordEventLink ?? null,
      pingRoleId: input.pingRoleId ?? null,
      participantRoleId: input.participantRoleId ?? null,
      rewardRoleId: input.rewardRoleId ?? null,
      winnerRoleId: input.winnerRoleId ?? null,
      loserRoleId: input.loserRoleId ?? null,
      accountabilityChannelId: input.accountabilityChannelId ?? null,
      weeklyTodoChannelId: input.weeklyTodoChannelId ?? null,
      dailyTodoChannelId: input.dailyTodoChannelId ?? null,
      gloryGardenChannelId: input.gloryGardenChannelId ?? null,
      reflectionThreadId: input.reflectionThreadId ?? null,
      stakesLine: input.stakesLine ?? null,
      punishmentPreviewLine: input.punishmentPreviewLine ?? null,
      resultsStakesBlock: input.resultsStakesBlock ?? null,
      consistencyShoutout: input.consistencyShoutout ?? null,
      movieNightLine: input.movieNightLine ?? null,
      emojiOrNameStep: input.emojiOrNameStep ?? null,
      updatedById: actor.id,
   };

   await prisma.$transaction(async (tx) => {
      const existing = await tx.announcementSettings.findUnique({
         where: { id: ANNOUNCEMENT_CONFIG_ID },
      });

      const saved = await tx.announcementSettings.upsert({
         where: { id: ANNOUNCEMENT_CONFIG_ID },
         create: { id: ANNOUNCEMENT_CONFIG_ID, ...data },
         update: data,
      });

      await recordAuditEvent(
         {
            actorId: actor.id,
            actorUsername: actor.username,
            actorDisplayName: actor.displayName ?? null,
            actionType: "ANNOUNCEMENT_CONFIG_UPDATED",
            targetEntityId: ANNOUNCEMENT_CONFIG_ID,
            targetEntityType: "ANNOUNCEMENT_CONFIG",
            targetEntityName: "Announcement placeholder settings",
            previousValue: existing ?? null,
            newValue: saved,
            auditReason: "Updated announcement placeholder settings",
         },
         { transactionClient: tx }
      );
   });
}

/**
 * Upserts the global (challengeId = null) template for a kind and writes an
 * immutable audit entry in the same transaction.
 */
export async function saveAnnouncementTemplate(
   input: SaveAnnouncementTemplateInput,
   actor: AnnouncementActor
): Promise<void> {
   await prisma.$transaction(async (tx) => {
      const existing = await tx.announcementTemplate.findFirst({
         where: {
            kind: input.kind,
            challengeId: null,
            format: input.format ?? null,
         },
      });

      const data = {
         title: input.title,
         body: input.body,
         channelId: input.channelId ?? null,
         enabled: input.enabled ?? true,
         updatedById: actor.id,
      };

      const saved = existing
         ? await tx.announcementTemplate.update({
              where: { id: existing.id },
              data,
           })
         : await tx.announcementTemplate.create({
              data: {
                 kind: input.kind,
                 challengeId: null,
                 format: input.format ?? null,
                 ...data,
              },
           });

      await recordAuditEvent(
         {
            actorId: actor.id,
            actorUsername: actor.username,
            actorDisplayName: actor.displayName ?? null,
            actionType: "ANNOUNCEMENT_TEMPLATE_UPDATED",
            targetEntityId: saved.id,
            targetEntityType: "ANNOUNCEMENT_TEMPLATE",
            targetEntityName: input.kind,
            previousValue: existing ?? null,
            newValue: saved,
            auditReason: `Updated ${input.kind} announcement template`,
         },
         { transactionClient: tx }
      );
   });
}

/**
 * Upserts the single scheduler offsets row and audits the change.
 */
export async function saveAnnouncementSchedule(
   input: SaveAnnouncementScheduleInput,
   actor: AnnouncementActor
): Promise<void> {
   await prisma.$transaction(async (tx) => {
      const existing = await tx.announcementSchedule.findUnique({
         where: { id: ANNOUNCEMENT_SCHEDULE_ID },
      });

      const data = {
         ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
         ...(input.createdLeadSec !== undefined
            ? { createdLeadSec: input.createdLeadSec }
            : {}),
         ...(input.teamFormationSec !== undefined
            ? { teamFormationSec: input.teamFormationSec }
            : {}),
         ...(input.startedOffsetSec !== undefined
            ? { startedOffsetSec: input.startedOffsetSec }
            : {}),
         ...(input.endedOffsetSec !== undefined
            ? { endedOffsetSec: input.endedOffsetSec }
            : {}),
         updatedById: actor.id,
      };

      const saved = await tx.announcementSchedule.upsert({
         where: { id: ANNOUNCEMENT_SCHEDULE_ID },
         create: { id: ANNOUNCEMENT_SCHEDULE_ID, ...data },
         update: data,
      });

      await recordAuditEvent(
         {
            actorId: actor.id,
            actorUsername: actor.username,
            actorDisplayName: actor.displayName ?? null,
            actionType: "ANNOUNCEMENT_SCHEDULE_UPDATED",
            targetEntityId: ANNOUNCEMENT_SCHEDULE_ID,
            targetEntityType: "ANNOUNCEMENT_SCHEDULE",
            targetEntityName: "Announcement schedule",
            previousValue: existing ?? null,
            newValue: saved,
            auditReason: "Updated announcement schedule offsets",
         },
         { transactionClient: tx }
      );
   });
}

/**
 * Stores the delivery channel/toggle in YptCronSettings (the same row the
 * ypt-bot scheduler reads with a 15s cache).
 */
export async function saveAnnouncementSettings(
   input: { channelId: string | null; enabled: boolean },
   actor: AnnouncementActor
): Promise<void> {
   await prisma.$transaction(async (tx) => {
      const existing = await tx.yptCronSettings.findUnique({
         where: { id: "default" },
      });

      const saved = await tx.yptCronSettings.upsert({
         where: { id: "default" },
         create: {
            id: "default",
            announcementChannelId: input.channelId,
            announcementsEnabled: input.enabled,
            updatedById: actor.id,
         },
         update: {
            announcementChannelId: input.channelId,
            announcementsEnabled: input.enabled,
            updatedById: actor.id,
         },
      });

      await recordAuditEvent(
         {
            actorId: actor.id,
            actorUsername: actor.username,
            actorDisplayName: actor.displayName ?? null,
            actionType: "ANNOUNCEMENT_SETTINGS_UPDATED",
            targetEntityId: "default",
            targetEntityType: "ANNOUNCEMENT_SETTINGS",
            targetEntityName: "Announcement delivery settings",
            previousValue: existing
               ? {
                    channelId: existing.announcementChannelId,
                    enabled: existing.announcementsEnabled,
                 }
               : null,
            newValue: {
               channelId: saved.announcementChannelId,
               enabled: saved.announcementsEnabled,
            },
            auditReason: "Updated announcement delivery settings",
         },
         { transactionClient: tx }
      );
   });
}

/**
 * Puts a FAILED/SKIPPED row back in the queue for the Tasker dispatcher.
 */
export async function requeueAnnouncement(
   outboxId: string,
   actor: AnnouncementActor
): Promise<boolean> {
   const result = await prisma.announcementOutbox.updateMany({
      where: { id: outboxId, status: { in: ["FAILED", "SKIPPED"] } },
      data: {
         status: "PENDING",
         attempts: 0,
         claimedAt: null,
         lastError: null,
      },
   });

   if (result.count > 0) {
      await recordAuditEvent({
         actorId: actor.id,
         actorUsername: actor.username,
         actorDisplayName: actor.displayName ?? null,
         actionType: "ANNOUNCEMENT_REQUEUED",
         targetEntityId: outboxId,
         targetEntityType: "ANNOUNCEMENT_OUTBOX",
         targetEntityName: "Announcement delivery",
         newValue: { status: "PENDING" },
         auditReason: "Admin re-queued a failed announcement",
      });
   }

   return result.count > 0;
}

/**
 * Resolves the template for a kind and challenge format (challenge override,
 * then global, then the built-in default copy) and renders it into an
 * immutable outbox payload.
 */
export async function buildOutboxEntry(
   kind: AnnouncementKindValue,
   challengeId: string | null,
   vars: Record<string, string | number | null | undefined>,
   format: "SOLOS" | "DUOS" | "TEAM_VS_TEAM" | null = null,
   client: {
      announcementTemplate: {
         findMany: (args: unknown) => Promise<TemplateRow[]>;
      };
      yptCronSettings?: {
         findUnique: (
            args: unknown
         ) => Promise<{ announcementChannelId: string | null } | null>;
      };
   } = prisma as never
): Promise<{
   kind: AnnouncementKindValue;
   challengeId: string | null;
   channelId: string;
   payload: Record<string, unknown>;
   dedupeKey: string;
} | null> {
   const [templates, settings] = await Promise.all([
      client.announcementTemplate.findMany({
         where: { kind, OR: [{ challengeId }, { challengeId: null }] },
      }),
      client.yptCronSettings?.findUnique({
         where: { id: "default" },
         select: { announcementChannelId: true },
      }) ?? Promise.resolve(null),
   ]);

   // Per-kind toggle: any matching row disabled suppresses the announcement.
   if (!isAnnouncementEnabled(templates, challengeId, format)) return null;

   const template = pickAnnouncementTemplate(templates, challengeId, format);

   const channelId =
      template?.channelId ?? settings?.announcementChannelId ?? null;
   if (!channelId) return null;

   const fallback = getDefaultAnnouncementTemplate(kind, format);
   const title = renderAnnouncementTemplate(
      template?.title ?? fallback.title,
      vars
   );
   const body = renderAnnouncementTemplate(
      template?.body ?? fallback.body,
      vars
   );

   const prefix = {
      CHALLENGE_CREATED: "created",
      TEAM_FORMATION_DONE: "teamformed",
      CHALLENGE_STARTED: "started",
      CHALLENGE_ENDED: "ended",
      ENROLLMENT_REMINDER: "enrollment",
   }[kind];

   return {
      kind,
      challengeId,
      channelId,
      payload: {
         version: ANNOUNCEMENT_PAYLOAD_VERSION,
         kind,
         title,
         description: body,
      },
      dedupeKey: `${prefix}:${challengeId ?? "global"}`,
   };
}

/**
 * Resolves `:name:` shortcodes in the given text to Discord emoji markup
 * (`<:name:id>` / `<a:name:id>`) using the configured guild's emoji list.
 * Custom emoji live per guild, so `DISCORD_GUILD_ID` is required for this.
 * Unknown names and any lookup failure leave the text untouched.
 */
export async function resolveEmojiShortcodes(text: string): Promise<string> {
   const names = extractEmojiShortcodes(text);
   if (names.length === 0) return text;

   const guildId = getServerEnv().DISCORD_GUILD_ID;
   if (!guildId) return text;

   try {
      const emojis = await requestDiscord<
         Array<{ id: string; name: string | null; animated?: boolean }>
      >(`/guilds/${guildId}/emojis`);

      const resolved: Record<string, string> = {};
      for (const emoji of emojis) {
         if (!emoji.name) continue;
         const key = emoji.name.toLowerCase();
         if (resolved[key]) continue;
         resolved[key] =
            `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`;
      }

      return replaceEmojiShortcodes(text, resolved);
   } catch {
      return text;
   }
}

/**
 * Sends a one-off test message straight to Discord through the shared
 * `@holdmetoit/discord` REST helper. Unlike real announcements this bypasses
 * the outbox and the Tasker bot, so admins get immediate delivery feedback.
 */
export async function sendTestAnnouncement(input: {
   channelId: string;
   title: string;
   body: string;
}): Promise<{ success: boolean; error?: string }> {
   const title = await resolveEmojiShortcodes(input.title);
   const body = await resolveEmojiShortcodes(input.body);

   const parts = buildAnnouncementMessages({
      version: ANNOUNCEMENT_PAYLOAD_VERSION,
      kind: "CHALLENGE_CREATED",
      title,
      description: body,
   });

   if (parts.length === 0) {
      return { success: false, error: "Message is empty." };
   }

   for (const content of parts) {
      const result = await sendChannelMessage({
         channelId: input.channelId,
         content,
         allowedMentions: buildAnnouncementAllowedMentions(content),
      });
      if (!result.success) {
         return {
            success: false,
            error: result.error ?? "Discord rejected the message.",
         };
      }
   }

   return { success: true };
}

/**
 * Best-effort enqueue used by challenge lifecycle actions: an announcement can
 * never fail or roll back the action that triggered it. The unique dedupeKey
 * makes repeated calls safe.
 */
export async function enqueueChallengeAnnouncement(
   kind: AnnouncementKindValue,
   challengeId: string,
   vars: Record<string, string | number | null | undefined>,
   format: "SOLOS" | "DUOS" | "TEAM_VS_TEAM" | null = null
): Promise<number> {
   try {
      const entry = await buildOutboxEntry(kind, challengeId, vars, format);
      if (!entry) return 0;

      const result = await prisma.announcementOutbox.createMany({
         data: [
            {
               ...entry,
               payload: entry.payload as Prisma.InputJsonValue,
            },
         ],
         skipDuplicates: true,
      });
      return result.count;
   } catch {
      return 0;
   }
}

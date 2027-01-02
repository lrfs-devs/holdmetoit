import { Prisma } from "@prisma/client";
import { prisma } from "@/core/db";
import { getServerEnv } from "@/core/env/server";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import { resetYptSettingsCache } from "@/features/ypt-settings/data/ypt-settings.repository";
import {
   ANNOUNCEMENT_PAYLOAD_VERSION,
   buildAnnouncementAllowedMentions,
   buildAnnouncementMessages,
   extractEmojiShortcodes,
   fetchGuildEmojis,
   isTeamFormationDone,
   openDirectMessageChannel,
   renderAnnouncementTemplate,
   replaceEmojiShortcodes,
   sendChannelMessage,
} from "@holdmetoit/discord";
import { getDefaultAnnouncementTemplate } from "../domain/announcement-templates";
import { buildChallengeAnnouncementVars } from "./announcement-vars";
import {
   isAnnouncementEnabled,
   normalizeAnnouncementFormat,
   pickAnnouncementTemplate,
} from "../domain/announcement-resolution";
import type {
   SaveAnnouncementScheduleInput,
   SaveAnnouncementSetupInput,
   SaveAnnouncementTemplateInput,
} from "../domain/announcement.schema";
import {
   TEAM_FORMATION_ACCEPTANCE_COOLDOWN_SECONDS,
   TEAM_FORMATION_DECLINED_REASON,
   type AnnouncementAdminView,
   type AnnouncementKindValue,
   type AnnouncementOutboxRowView,
   type AnnouncementScheduleView,
   type AnnouncementTemplateView,
} from "../domain/announcement.types";

export const ANNOUNCEMENT_SCHEDULE_ID = "default";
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

/**
 * Loads everything the admin announcements page renders: global templates,
 * scheduler offsets, delivery-level settings and the recent outbox.
 */
export async function getAnnouncementAdminView(): Promise<AnnouncementAdminView> {
   const [templates, schedule, settings, outbox] = await Promise.all([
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
         select: {
            announcementChannelId: true,
            announcementsEnabled: true,
         },
      }),
      prisma.announcementOutbox.findMany({
         orderBy: { createdAt: "desc" },
         take: OUTBOX_PAGE_SIZE,
      }),
   ]);

   const outboxRows = outbox;
   const challengeIds = [
      ...new Set(
         outboxRows
            .map((row) => row.challengeId)
            .filter((id): id is string => Boolean(id))
      ),
   ];
   const challengeTitleById = new Map<string, string>();
   if (challengeIds.length > 0) {
      const challenges = await prisma.challenge.findMany({
         where: { id: { in: challengeIds } },
         select: { id: true, title: true },
      });
      for (const challenge of challenges) {
         challengeTitleById.set(challenge.id, challenge.title);
      }
   }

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
      outbox: outboxRows.map((row): AnnouncementOutboxRowView => ({
         id: row.id,
         kind: row.kind as AnnouncementKindValue,
         challengeId: row.challengeId,
         challengeTitle: row.challengeId
            ? (challengeTitleById.get(row.challengeId) ?? null)
            : null,
         channelId: row.channelId,
         status: row.status as AnnouncementOutboxRowView["status"],
         attempts: row.attempts,
         lastError: row.lastError,
         dedupeKey: row.dedupeKey,
         sentAt: row.sentAt?.toISOString() ?? null,
         messageId: row.messageId,
         createdAt: row.createdAt.toISOString(),
         acceptReadyAt: row.acceptReadyAt?.toISOString() ?? null,
      })),
   };
}

/**
 * Upserts the global (challengeId = null) template for a kind and writes an
 * immutable audit entry in the same transaction.
 */
export async function saveAnnouncementTemplate(
   input: SaveAnnouncementTemplateInput,
   actor: AnnouncementActor
): Promise<void> {
   const format = normalizeAnnouncementFormat(input.kind, input.format ?? null);

   await prisma.$transaction(async (tx) => {
      const existing = await tx.announcementTemplate.findFirst({
         where: {
            kind: input.kind,
            challengeId: null,
            format,
         },
      });

      let enabled: boolean;
      if (existing) {
         enabled = input.enabled ?? existing.enabled;
      } else if (input.enabled !== undefined) {
         enabled = input.enabled;
      } else if (format !== null) {
         const shared = await tx.announcementTemplate.findFirst({
            where: { kind: input.kind, challengeId: null, format: null },
         });
         enabled = shared?.enabled ?? true;
      } else {
         enabled = true;
      }

      const data = {
         title: input.title,
         body: input.body,
         channelId: input.channelId ?? null,
         enabled,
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
                 format,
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
 * Turns all global templates for a kind on or off. The shared row is used as
 * the durable kill-switch row (created disabled when needed); every format
 * row is normalized to the same state.
 */
export async function setAnnouncementKindEnabled(
   kind: AnnouncementKindValue,
   enabled: boolean,
   actor: AnnouncementActor
): Promise<void> {
   await prisma.$transaction(async (tx) => {
      const rows = await tx.announcementTemplate.findMany({
         where: { kind, challengeId: null },
      });
      if (rows.length === 0 && enabled) return;

      const shared = rows.find((row) => (row.format ?? null) === null);
      let sharedId = shared?.id ?? null;

      if (!shared && !enabled) {
         const fallback = getDefaultAnnouncementTemplate(kind, null);
         const created = await tx.announcementTemplate.create({
            data: {
               kind,
               challengeId: null,
               format: null,
               title: fallback.title,
               body: fallback.body,
               channelId: null,
               enabled,
               updatedById: actor.id,
            },
         });
         sharedId = created.id;
      }

      await tx.announcementTemplate.updateMany({
         where: { kind, challengeId: null },
         data: { enabled, updatedById: actor.id },
      });

      await recordAuditEvent(
         {
            actorId: actor.id,
            actorUsername: actor.username,
            actorDisplayName: actor.displayName ?? null,
            actionType: "ANNOUNCEMENT_TEMPLATE_UPDATED",
            targetEntityId: sharedId ?? `kind:${kind}`,
            targetEntityType: "ANNOUNCEMENT_TEMPLATE",
            targetEntityName: kind,
            previousValue: {
               kind,
               enabled: rows.every((row) => row.enabled !== false),
            },
            newValue: { kind, enabled },
            auditReason: `Turned ${kind} announcements ${enabled ? "on" : "off"}`,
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
 * Sets the global announcements kill switch on both legacy storage locations
 * (YptCronSettings + AnnouncementSchedule) so they can never disagree.
 */
export async function setAnnouncementsEnabled(
   enabled: boolean,
   actor: AnnouncementActor
): Promise<void> {
   await prisma.$transaction(async (tx) => {
      const existingYpt = await tx.yptCronSettings.findUnique({
         where: { id: "default" },
      });
      const existingSchedule = await tx.announcementSchedule.findUnique({
         where: { id: ANNOUNCEMENT_SCHEDULE_ID },
      });

      await tx.yptCronSettings.upsert({
         where: { id: "default" },
         create: {
            id: "default",
            announcementsEnabled: enabled,
            updatedById: actor.id,
         },
         update: {
            announcementsEnabled: enabled,
            updatedById: actor.id,
         },
      });

      await tx.announcementSchedule.upsert({
         where: { id: ANNOUNCEMENT_SCHEDULE_ID },
         create: {
            id: ANNOUNCEMENT_SCHEDULE_ID,
            enabled,
            updatedById: actor.id,
         },
         update: { enabled, updatedById: actor.id },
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
            previousValue: {
               enabled:
                  (existingYpt?.announcementsEnabled ?? true) &&
                  (existingSchedule?.enabled ?? true),
            },
            newValue: { enabled },
            auditReason: "Updated global announcement switch",
         },
         { transactionClient: tx }
      );
   });

   resetYptSettingsCache();
}

/**
 * Saves the Settings tab default channel without touching the global enabled
 * flag or reminder lead time.
 */
export async function saveAnnouncementSetup(
   input: SaveAnnouncementSetupInput,
   actor: AnnouncementActor
): Promise<void> {
   await prisma.$transaction(async (tx) => {
      const existingYpt = await tx.yptCronSettings.findUnique({
         where: { id: "default" },
      });
      const savedYpt = await tx.yptCronSettings.upsert({
         where: { id: "default" },
         create: {
            id: "default",
            announcementChannelId: input.channelId,
            updatedById: actor.id,
         },
         update: {
            announcementChannelId: input.channelId,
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
            previousValue: existingYpt
               ? {
                    channelId: existingYpt.announcementChannelId,
                    enabled: existingYpt.announcementsEnabled,
                 }
               : null,
            newValue: {
               channelId: savedYpt.announcementChannelId,
               enabled: savedYpt.announcementsEnabled,
            },
            auditReason: "Updated announcement delivery settings",
         },
         { transactionClient: tx }
      );
   });

   resetYptSettingsCache();
}

/**
 * Puts a SENT/FAILED/SKIPPED row back in the queue for the Tasker dispatcher.
 * Rebuilds the payload and channel from the current template and challenge
 * variables, and resets delivery progress so the retry sends the latest copy
 * from the first message part.
 */
export async function requeueAnnouncement(
   outboxId: string,
   actor: AnnouncementActor
): Promise<boolean> {
   const row = await prisma.announcementOutbox.findUnique({
      where: { id: outboxId },
      select: { status: true, kind: true, challengeId: true, lastError: true },
   });
   if (
      !row ||
      (row.status !== "SENT" &&
         row.status !== "FAILED" &&
         row.status !== "SKIPPED")
   ) {
      return false;
   }

   const isDeclined =
      row.kind === "TEAM_FORMATION_DONE" &&
      row.status === "SKIPPED" &&
      row.lastError === TEAM_FORMATION_DECLINED_REASON;
   const kind = row.kind as AnnouncementKindValue;
   let entry: Awaited<ReturnType<typeof buildOutboxEntry>> = null;

   if (row.challengeId) {
      const [challenge, vars] = await Promise.all([
         prisma.challenge.findUnique({
            where: { id: row.challengeId },
            select: { format: true },
         }),
         buildChallengeAnnouncementVars(row.challengeId, kind),
      ]);
      if (!challenge || !vars) return false;
      entry = await buildOutboxEntry(
         kind,
         row.challengeId,
         vars,
         challenge.format
      );
   } else {
      entry = await buildOutboxEntry(kind, null, {}, null);
   }

   if (!entry) return false;

   const resend = row.status === "SENT";
   const result = await prisma.announcementOutbox.updateMany({
      where: { id: outboxId, status: row.status },
      data: {
         status: "PENDING",
         attempts: 0,
         claimedAt: null,
         claimToken: null,
         nextAttemptAt: null,
         lastError: null,
         acceptReadyAt: null,
         sentAt: null,
         messageId: null,
         sentParts: 0,
         messageIds: [],
         channelId: entry.channelId,
         payload: entry.payload as Prisma.InputJsonValue,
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
         newValue: { status: "PENDING", resend },
         auditReason:
            row.status === "SENT"
               ? "Admin requested a resend of a sent announcement"
               : isDeclined
                 ? "Admin re-queued a declined team formation announcement"
                 : "Admin re-queued a failed announcement",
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

   const effectiveFormat = normalizeAnnouncementFormat(kind, format);

   // Per-kind toggle: any matching row disabled suppresses the announcement.
   if (!isAnnouncementEnabled(templates, challengeId, effectiveFormat)) {
      return null;
   }

   const template = pickAnnouncementTemplate(
      templates,
      challengeId,
      effectiveFormat
   );

   const channelId =
      template?.channelId ?? settings?.announcementChannelId ?? null;
   if (!channelId) return null;

   const fallback = getDefaultAnnouncementTemplate(kind, effectiveFormat);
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
      const emojis = await fetchGuildEmojis(guildId);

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
 * Sends a one-off test message to the admin's Discord DMs through the shared
 * `@holdmetoit/discord` REST helpers. Unlike real announcements this bypasses
 * the outbox and the Tasker bot, so admins get immediate delivery feedback.
 */
export async function sendTestAnnouncement(input: {
   discordUserId: string;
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

   const opened = await openDirectMessageChannel(input.discordUserId);
   if (!opened.success) {
      return { success: false, error: opened.error };
   }

   for (const content of parts) {
      const result = await sendChannelMessage({
         channelId: opened.channelId,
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

export interface PendingTeamFormationAnnouncement {
   id: string;
   acceptReadyAt: string;
   remainingMs: number;
}

function toPendingTeamFormationAnnouncement(
   row: {
      id: string;
      acceptReadyAt: Date | null;
   },
   now = Date.now()
): PendingTeamFormationAnnouncement | null {
   if (!row.acceptReadyAt) return null;
   return {
      id: row.id,
      acceptReadyAt: row.acceptReadyAt.toISOString(),
      remainingMs: Math.max(0, row.acceptReadyAt.getTime() - now),
   };
}

/**
 * Returns the team-formation outbox row that is waiting for admin acceptance,
 * including the remaining cooldown so a reopened modal can resume the timer.
 */
export async function getPendingTeamFormationAnnouncement(
   challengeId: string
): Promise<PendingTeamFormationAnnouncement | null> {
   try {
      const row = await prisma.announcementOutbox.findFirst({
         where: {
            kind: "TEAM_FORMATION_DONE",
            challengeId,
            status: "PENDING",
            acceptReadyAt: { not: null },
            claimedAt: null,
         },
         orderBy: { createdAt: "desc" },
         select: { id: true, acceptReadyAt: true },
      });
      if (!row) return null;
      return toPendingTeamFormationAnnouncement(row);
   } catch {
      return null;
   }
}

/**
 * Creates a pending team-formation announcement locked behind a 60-second
 * cooldown + admin acceptance. Returns null when the kind is disabled, no
 * channel resolves, or a row for this challenge already exists.
 */
export async function createPendingTeamFormationAnnouncement(input: {
   challengeId: string;
   vars: Record<string, string | number | null | undefined>;
   format: "SOLOS" | "DUOS" | "TEAM_VS_TEAM" | null;
}): Promise<PendingTeamFormationAnnouncement | null> {
   try {
      const entry = await buildOutboxEntry(
         "TEAM_FORMATION_DONE",
         input.challengeId,
         input.vars,
         input.format
      );
      if (!entry) return null;

      const now = new Date();
      const acceptReadyAt = new Date(
         now.getTime() + TEAM_FORMATION_ACCEPTANCE_COOLDOWN_SECONDS * 1000
      );
      try {
         const created = await prisma.announcementOutbox.create({
            data: {
               ...entry,
               payload: entry.payload as Prisma.InputJsonValue,
               status: "PENDING",
               acceptReadyAt,
            },
            select: { id: true, acceptReadyAt: true },
         });
         return toPendingTeamFormationAnnouncement(created, now.getTime());
      } catch (error) {
         if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            (error as { code?: unknown }).code === "P2002"
         ) {
            return getPendingTeamFormationAnnouncement(input.challengeId);
         }
         throw error;
      }
   } catch {
      return null;
   }
}

export type AcceptTeamFormationResult =
   | { ok: true }
   | {
        ok: false;
        code: "NOT_FOUND" | "ROSTER_INCOMPLETE";
        message: string;
     };

/**
 * Releases a pending team-formation announcement (allowed immediately while
 * the cooldown is active), re-validating that the roster is still complete.
 * Incomplete/stale rows are removed so the scheduler can enqueue later once
 * the roster is finalized.
 */
export async function acceptPendingTeamFormationAnnouncement(
   challengeId: string
): Promise<AcceptTeamFormationResult> {
   const row = await prisma.announcementOutbox.findFirst({
      where: {
         kind: "TEAM_FORMATION_DONE",
         challengeId,
         status: "PENDING",
         acceptReadyAt: { not: null },
         claimedAt: null,
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, acceptReadyAt: true },
   });
   if (!row || !row.acceptReadyAt) {
      return {
         ok: false,
         code: "NOT_FOUND",
         message: "No team formation announcement is waiting for acceptance.",
      };
   }

   const [challenge, participants] = await Promise.all([
      prisma.challenge.findUnique({
         where: { id: challengeId },
         select: {
            id: true,
            format: true,
            isDeleted: true,
            resultsLockedAt: true,
         },
      }),
      prisma.challengeParticipant.findMany({
         where: { challengeId, isWithdrawn: false },
         select: { teamId: true },
      }),
   ]);

   if (
      !challenge ||
      challenge.isDeleted ||
      challenge.resultsLockedAt !== null ||
      !isTeamFormationDone(challenge, participants)
   ) {
      await prisma.announcementOutbox
         .deleteMany({
            where: {
               id: row.id,
               acceptReadyAt: { not: null },
               claimedAt: null,
            },
         })
         .catch(() => undefined);
      return {
         ok: false,
         code: "ROSTER_INCOMPLETE",
         message:
            "Team roster changed; team formation is not complete anymore.",
      };
   }

   const updated = await prisma.announcementOutbox.updateMany({
      where: {
         id: row.id,
         status: "PENDING",
         acceptReadyAt: { not: null },
         claimedAt: null,
      },
      data: { acceptReadyAt: null },
   });
   if (updated.count === 0) {
      return {
         ok: false,
         code: "NOT_FOUND",
         message: "No team formation announcement is waiting for acceptance.",
      };
   }

   return { ok: true };
}

/**
 * Cancels a pending team-formation announcement before delivery. The row is
 * kept as a SKIPPED tombstone so the dedupe key blocks the scheduler from
 * re-enqueueing it; team reset clears the tombstone when a fresh formation is
 * intended.
 */
export async function declinePendingTeamFormationAnnouncement(
   challengeId: string
): Promise<{ declined: boolean }> {
   const result = await prisma.announcementOutbox.updateMany({
      where: {
         kind: "TEAM_FORMATION_DONE",
         challengeId,
         status: "PENDING",
         acceptReadyAt: { not: null },
         claimedAt: null,
      },
      data: {
         status: "SKIPPED",
         lastError: TEAM_FORMATION_DECLINED_REASON,
         acceptReadyAt: null,
      },
   });
   return { declined: result.count > 0 };
}

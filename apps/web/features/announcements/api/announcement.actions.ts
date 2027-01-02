"use server";

import { revalidatePath } from "next/cache";
import { toClientError } from "@/core/errors";
import {
   AdminAccessError,
   requireAdminUser,
} from "@/features/auth/api/require-admin";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import {
   getAnnouncementAdminView,
   requeueAnnouncement,
   saveAnnouncementSchedule,
   saveAnnouncementSettings,
   saveAnnouncementSetup,
   saveAnnouncementTemplate,
   sendTestAnnouncement,
   setAnnouncementKindEnabled,
   setAnnouncementsEnabled,
} from "../data/announcement.repository";
import {
   previewAnnouncementSchema,
   requeueAnnouncementSchema,
   saveAnnouncementScheduleSchema,
   saveAnnouncementSetupSchema,
   saveAnnouncementTemplateSchema,
   setAnnouncementKindEnabledSchema,
   setAnnouncementsEnabledSchema,
   testAnnouncementSchema,
} from "../domain/announcement.schema";
import { buildAnnouncementPreview } from "../domain/announcement-preview";
import type {
   AnnouncementActionResult,
   AnnouncementAdminView,
   AnnouncementPreview,
} from "../domain/announcement.types";

const FORBIDDEN = {
   ok: false as const,
   code: "FORBIDDEN_NOT_ADMIN",
   message: "Host administrative permissions required.",
};

function isAdminAccessError(error: unknown): boolean {
   return (
      error instanceof AdminAccessError ||
      (error as { code?: string })?.code === "FORBIDDEN_NOT_ADMIN"
   );
}

function revalidateAnnouncements(): void {
   try {
      revalidatePath("/admin/announcements");
      revalidatePath("/admin");
   } catch {
      // Ignore outside a Next.js request context (Vitest).
   }
}

export async function getAnnouncementAdminViewAction(): Promise<
   AnnouncementActionResult<AnnouncementAdminView>
> {
   try {
      await requireAdminUser();
      return { ok: true, data: await getAnnouncementAdminView() };
   } catch (error) {
      if (isAdminAccessError(error)) return FORBIDDEN;
      const clientError = toClientError(error, {
         scope: "announcements.get",
         defaultCode: "FETCH_ANNOUNCEMENTS_FAILED",
         defaultMessage: "Failed to load announcements.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function saveAnnouncementTemplateAction(
   input: unknown
): Promise<AnnouncementActionResult<AnnouncementAdminView>> {
   try {
      const admin = await requireAdminUser();
      const parsed = saveAnnouncementTemplateSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message: parsed.error.issues[0]?.message ?? "Invalid template.",
         };
      }

      await saveAnnouncementTemplate(parsed.data, {
         id: admin.id,
         username: admin.username,
         displayName: admin.displayName,
      });
      revalidateAnnouncements();

      return { ok: true, data: await getAnnouncementAdminView() };
   } catch (error) {
      if (isAdminAccessError(error)) return FORBIDDEN;
      const clientError = toClientError(error, {
         scope: "announcements.save_template",
         defaultCode: "SAVE_ANNOUNCEMENT_TEMPLATE_FAILED",
         defaultMessage: "Failed to save the announcement template.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function saveAnnouncementScheduleAction(
   input: unknown
): Promise<AnnouncementActionResult<AnnouncementAdminView>> {
   try {
      const admin = await requireAdminUser();
      const parsed = saveAnnouncementScheduleSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message: parsed.error.issues[0]?.message ?? "Invalid schedule.",
         };
      }

      await saveAnnouncementSchedule(parsed.data, {
         id: admin.id,
         username: admin.username,
         displayName: admin.displayName,
      });
      revalidateAnnouncements();

      return { ok: true, data: await getAnnouncementAdminView() };
   } catch (error) {
      if (isAdminAccessError(error)) return FORBIDDEN;
      const clientError = toClientError(error, {
         scope: "announcements.save_schedule",
         defaultCode: "SAVE_ANNOUNCEMENT_SCHEDULE_FAILED",
         defaultMessage: "Failed to save the announcement schedule.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function saveAnnouncementSettingsAction(
   input: unknown
): Promise<AnnouncementActionResult<AnnouncementAdminView>> {
   try {
      const admin = await requireAdminUser();
      const parsed = saveAnnouncementSetupSchema.safeParse({
         channelId: (input as { channelId?: unknown })?.channelId ?? null,
      });
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message: parsed.error.issues[0]?.message ?? "Invalid channel ID.",
         };
      }

      await saveAnnouncementSettings(
         {
            channelId: parsed.data.channelId,
            enabled: Boolean((input as { enabled?: unknown })?.enabled ?? true),
         },
         {
            id: admin.id,
            username: admin.username,
            displayName: admin.displayName,
         }
      );
      revalidateAnnouncements();

      return { ok: true, data: await getAnnouncementAdminView() };
   } catch (error) {
      if (isAdminAccessError(error)) return FORBIDDEN;
      const clientError = toClientError(error, {
         scope: "announcements.save_settings",
         defaultCode: "SAVE_ANNOUNCEMENT_SETTINGS_FAILED",
         defaultMessage: "Failed to save announcement settings.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function setAnnouncementKindEnabledAction(
   input: unknown
): Promise<AnnouncementActionResult<AnnouncementAdminView>> {
   try {
      const admin = await requireAdminUser();
      const parsed = setAnnouncementKindEnabledSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message:
               parsed.error.issues[0]?.message ??
               "Invalid announcement toggle.",
         };
      }

      await setAnnouncementKindEnabled(parsed.data.kind, parsed.data.enabled, {
         id: admin.id,
         username: admin.username,
         displayName: admin.displayName,
      });
      revalidateAnnouncements();
      return { ok: true, data: await getAnnouncementAdminView() };
   } catch (error) {
      if (isAdminAccessError(error)) return FORBIDDEN;
      const clientError = toClientError(error, {
         scope: "announcements.set_kind_enabled",
         defaultCode: "SET_ANNOUNCEMENT_KIND_ENABLED_FAILED",
         defaultMessage: "Failed to update the announcement switch.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function setAnnouncementsEnabledAction(
   input: unknown
): Promise<AnnouncementActionResult<AnnouncementAdminView>> {
   try {
      const admin = await requireAdminUser();
      const parsed = setAnnouncementsEnabledSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message:
               parsed.error.issues[0]?.message ??
               "Invalid announcement switch.",
         };
      }

      await setAnnouncementsEnabled(parsed.data.enabled, {
         id: admin.id,
         username: admin.username,
         displayName: admin.displayName,
      });
      revalidateAnnouncements();
      return { ok: true, data: await getAnnouncementAdminView() };
   } catch (error) {
      if (isAdminAccessError(error)) return FORBIDDEN;
      const clientError = toClientError(error, {
         scope: "announcements.set_enabled",
         defaultCode: "SET_ANNOUNCEMENTS_ENABLED_FAILED",
         defaultMessage: "Failed to update announcements.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function saveAnnouncementSetupAction(
   input: unknown
): Promise<AnnouncementActionResult<AnnouncementAdminView>> {
   try {
      const admin = await requireAdminUser();
      const parsed = saveAnnouncementSetupSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message:
               parsed.error.issues[0]?.message ??
               "Invalid announcement settings.",
         };
      }

      await saveAnnouncementSetup(parsed.data, {
         id: admin.id,
         username: admin.username,
         displayName: admin.displayName,
      });
      revalidateAnnouncements();
      return { ok: true, data: await getAnnouncementAdminView() };
   } catch (error) {
      if (isAdminAccessError(error)) return FORBIDDEN;
      const clientError = toClientError(error, {
         scope: "announcements.save_setup",
         defaultCode: "SAVE_ANNOUNCEMENT_SETUP_FAILED",
         defaultMessage: "Failed to save announcement settings.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function requeueAnnouncementAction(
   input: unknown
): Promise<AnnouncementActionResult<AnnouncementAdminView>> {
   try {
      const admin = await requireAdminUser();
      const parsed = requeueAnnouncementSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message: "Invalid outbox id.",
         };
      }

      const requeued = await requeueAnnouncement(parsed.data.outboxId, {
         id: admin.id,
         username: admin.username,
         displayName: admin.displayName,
      });
      revalidateAnnouncements();

      if (!requeued) {
         return {
            ok: false,
            code: "NOT_REQUEUEABLE",
            message:
               "Only sent, failed, or skipped announcements can be retried, and the template must be enabled with a destination channel.",
         };
      }

      return { ok: true, data: await getAnnouncementAdminView() };
   } catch (error) {
      if (isAdminAccessError(error)) return FORBIDDEN;
      const clientError = toClientError(error, {
         scope: "announcements.requeue",
         defaultCode: "REQUEUE_ANNOUNCEMENT_FAILED",
         defaultMessage: "Failed to re-queue the announcement.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

/**
 * Renders a preview of the plain message from the current editor draft.
 */
export async function previewAnnouncementAction(
   input: unknown
): Promise<AnnouncementActionResult<AnnouncementPreview>> {
   try {
      await requireAdminUser();
      const parsed = previewAnnouncementSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message: parsed.error.issues[0]?.message ?? "Invalid preview.",
         };
      }

      const preview = buildAnnouncementPreview({
         kind: parsed.data.kind,
         format: parsed.data.format ?? null,
         title: parsed.data.title,
         body: parsed.data.body,
      });

      return { ok: true, data: preview };
   } catch (error) {
      if (isAdminAccessError(error)) return FORBIDDEN;
      const clientError = toClientError(error, {
         scope: "announcements.preview",
         defaultCode: "PREVIEW_ANNOUNCEMENT_FAILED",
         defaultMessage: "Failed to render the preview.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

/**
 * Sends the current draft to the admin's Discord DMs immediately (no outbox),
 * so admins can verify formatting before saving.
 */
export async function testAnnouncementAction(
   input: unknown
): Promise<AnnouncementActionResult<{ delivered: true }>> {
   try {
      const admin = await requireAdminUser();
      const parsed = testAnnouncementSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message: parsed.error.issues[0]?.message ?? "Invalid test message.",
         };
      }

      if (!admin.discordId) {
         return {
            ok: false,
            code: "NO_DISCORD_ACCOUNT",
            message:
               "Your account is not linked to Discord. Sign in with Discord and try again.",
         };
      }

      const rendered = buildAnnouncementPreview({
         kind: parsed.data.kind,
         format: parsed.data.format ?? null,
         title: parsed.data.title,
         body: parsed.data.body,
      });

      const result = await sendTestAnnouncement({
         discordUserId: admin.discordId,
         title: rendered.title,
         body: rendered.description,
      });
      if (!result.success) {
         return {
            ok: false,
            code: "TEST_ANNOUNCEMENT_FAILED",
            message:
               "Could not send a Discord DM. Allow direct messages from server members in Discord and try again.",
         };
      }

      await recordAuditEvent({
         actorId: admin.id,
         actorUsername: admin.username,
         actorDisplayName: admin.displayName,
         actionType: "ANNOUNCEMENT_TESTED",
         targetEntityId: admin.id,
         targetEntityType: "ANNOUNCEMENT_SETTINGS",
         targetEntityName: "Announcement test send",
         newValue: { recipient: "dm", discordUserId: admin.discordId },
         auditReason: "Admin sent a test announcement to Discord DMs",
      });

      return { ok: true, data: { delivered: true } };
   } catch (error) {
      if (isAdminAccessError(error)) return FORBIDDEN;
      const clientError = toClientError(error, {
         scope: "announcements.test",
         defaultCode: "TEST_ANNOUNCEMENT_FAILED",
         defaultMessage: "Failed to send the test message.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

"use server";

import { revalidatePath } from "next/cache";
import { toClientError } from "@/core/errors";
import {
   AdminAccessError,
   requireAdminUser,
} from "@/features/auth/api/require-admin";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import {
   buildAnnouncementContent,
   buildAnnouncementMessages,
} from "@holdmetoit/discord";
import {
   getAnnouncementAdminView,
   requeueAnnouncement,
   saveAnnouncementConfig,
   saveAnnouncementSchedule,
   saveAnnouncementSettings,
   saveAnnouncementTemplate,
   sendTestAnnouncement,
} from "../data/announcement.repository";
import {
   announcementChannelIdSchema,
   previewAnnouncementSchema,
   requeueAnnouncementSchema,
   saveAnnouncementConfigSchema,
   saveAnnouncementScheduleSchema,
   saveAnnouncementTemplateSchema,
   testAnnouncementSchema,
} from "../domain/announcement.schema";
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
      const parsed = announcementChannelIdSchema
         .nullable()
         .safeParse((input as { channelId?: unknown })?.channelId ?? null);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message: parsed.error.issues[0]?.message ?? "Invalid channel ID.",
         };
      }

      await saveAnnouncementSettings(
         {
            channelId: parsed.data,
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

export async function saveAnnouncementConfigAction(
   input: unknown
): Promise<AnnouncementActionResult<AnnouncementAdminView>> {
   try {
      const admin = await requireAdminUser();
      const parsed = saveAnnouncementConfigSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message:
               parsed.error.issues[0]?.message ??
               "Invalid announcement settings.",
         };
      }

      await saveAnnouncementConfig(parsed.data, {
         id: admin.id,
         username: admin.username,
         displayName: admin.displayName,
      });
      revalidateAnnouncements();

      return { ok: true, data: await getAnnouncementAdminView() };
   } catch (error) {
      if (isAdminAccessError(error)) return FORBIDDEN;
      const clientError = toClientError(error, {
         scope: "announcements.save_config",
         defaultCode: "SAVE_ANNOUNCEMENT_CONFIG_FAILED",
         defaultMessage: "Failed to save the announcement settings.",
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
            message: "Only failed or skipped announcements can be re-queued.",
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

      const payload = {
         version: 1,
         kind: "CHALLENGE_STARTED" as const,
         title: parsed.data.title,
         description: parsed.data.body,
      };
      const content = buildAnnouncementContent(payload);
      const parts = buildAnnouncementMessages(payload);

      return {
         ok: true,
         data: {
            title: parsed.data.title,
            description: parsed.data.body,
            content,
            parts,
            partCount: parts.length,
         },
      };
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
 * Sends the current draft to a Discord channel immediately (no outbox), so
 * admins can verify formatting and channel permissions before saving.
 */
export async function testAnnouncementAction(
   input: unknown
): Promise<AnnouncementActionResult<{ channelId: string }>> {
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

      const result = await sendTestAnnouncement(parsed.data);
      if (!result.success) {
         return {
            ok: false,
            code: "TEST_ANNOUNCEMENT_FAILED",
            message: result.error ?? "Failed to send the test message.",
         };
      }

      await recordAuditEvent({
         actorId: admin.id,
         actorUsername: admin.username,
         actorDisplayName: admin.displayName,
         actionType: "ANNOUNCEMENT_TESTED",
         targetEntityId: parsed.data.channelId,
         targetEntityType: "ANNOUNCEMENT_SETTINGS",
         targetEntityName: "Announcement test send",
         newValue: { channelId: parsed.data.channelId },
         auditReason: "Admin sent a test announcement to Discord",
      });

      return { ok: true, data: { channelId: parsed.data.channelId } };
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

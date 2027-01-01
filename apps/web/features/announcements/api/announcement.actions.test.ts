import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
   class AdminAccessError extends Error {
      code = "FORBIDDEN_NOT_ADMIN";
   }
   return {
      AdminAccessError,
      requireAdminUser: vi.fn(),
      revalidatePath: vi.fn(),
      recordAuditEvent: vi.fn(),
      repo: {
         getAnnouncementAdminView: vi.fn(),
         requeueAnnouncement: vi.fn(),
         saveAnnouncementSchedule: vi.fn(),
         saveAnnouncementSettings: vi.fn(),
         saveAnnouncementSetup: vi.fn(),
         saveAnnouncementTemplate: vi.fn(),
         sendTestAnnouncement: vi.fn(),
         setAnnouncementKindEnabled: vi.fn(),
         setAnnouncementsEnabled: vi.fn(),
      },
   };
});

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/features/auth/api/require-admin", () => ({
   AdminAccessError: mocks.AdminAccessError,
   requireAdminUser: mocks.requireAdminUser,
}));
vi.mock("@/features/audit/data/audit-log.repository", () => ({
   recordAuditEvent: mocks.recordAuditEvent,
}));
vi.mock("../data/announcement.repository", () => mocks.repo);

import {
   previewAnnouncementAction,
   saveAnnouncementScheduleAction,
   saveAnnouncementSetupAction,
   setAnnouncementKindEnabledAction,
   setAnnouncementsEnabledAction,
   testAnnouncementAction,
} from "./announcement.actions";
import type { AnnouncementAdminView } from "../domain/announcement.types";

const admin = {
   id: "admin-1",
   username: "host",
   displayName: "Host",
   discordId: "300000000000000001",
};

const view: AnnouncementAdminView = {
   templates: [],
   schedule: {
      enabled: true,
      createdLeadSec: null,
      teamFormationSec: null,
      startedOffsetSec: null,
      endedOffsetSec: null,
      updatedAt: null,
   },
   outbox: [],
   settings: { channelId: "1503063279423979551", enabled: true },
   reminderLeadHours: 12,
};

const actor = {
   id: "admin-1",
   username: "host",
   displayName: "Host",
};

beforeEach(() => {
   vi.clearAllMocks();
   mocks.requireAdminUser.mockResolvedValue(admin);
   mocks.repo.getAnnouncementAdminView.mockResolvedValue(view);
   mocks.repo.sendTestAnnouncement.mockResolvedValue({ success: true });
   mocks.recordAuditEvent.mockResolvedValue(undefined);
});

describe("announcement actions", () => {
   it("previews the draft rendered with sample variables", async () => {
      const result = await previewAnnouncementAction({
         kind: "CHALLENGE_STARTED",
         format: "DUOS",
         title: "{CHALLENGE_NAME} is live",
         body: "Post in {WEEKLY_TODO_CHANNEL}",
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.data.title).toBe("Winter Grind is live");
      expect(result.data.description).toContain("<#1503063279423979551>");
      expect(result.data.mentionLabels["1503063279423979551"]).toBe(
         "weekly-todo"
      );
   });

   it("renders sample variables and sends a test message to the admin's Discord DMs", async () => {
      const result = await testAnnouncementAction({
         kind: "CHALLENGE_STARTED",
         format: null,
         title: "{CHALLENGE_NAME} is live",
         body: "Join {WEEKLY_TODO_CHANNEL}",
      });

      expect(result).toEqual({
         ok: true,
         data: { delivered: true },
      });
      expect(mocks.repo.sendTestAnnouncement).toHaveBeenCalledWith({
         discordUserId: "300000000000000001",
         title: "Winter Grind is live",
         body: "Join <#1503063279423979551>",
      });
      expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
         expect.objectContaining({
            actionType: "ANNOUNCEMENT_TESTED",
            targetEntityId: "admin-1",
            newValue: {
               recipient: "dm",
               discordUserId: "300000000000000001",
            },
         })
      );
   });

   it("rejects a test send when the admin has no linked Discord ID", async () => {
      mocks.requireAdminUser.mockResolvedValue({
         ...admin,
         discordId: null,
      });

      const result = await testAnnouncementAction({
         kind: "CHALLENGE_STARTED",
         format: null,
         title: "Title",
         body: "Body",
      });

      expect(result).toEqual({
         ok: false,
         code: "NO_DISCORD_ACCOUNT",
         message:
            "Your account is not linked to Discord. Sign in with Discord and try again.",
      });
      expect(mocks.repo.sendTestAnnouncement).not.toHaveBeenCalled();
   });

   it("returns a friendly DM error when Discord refuses the message", async () => {
      mocks.repo.sendTestAnnouncement.mockResolvedValue({
         success: false,
         error: "Discord API error (403): Cannot send messages to this user",
      });

      const result = await testAnnouncementAction({
         kind: "CHALLENGE_STARTED",
         format: null,
         title: "Title",
         body: "Body",
      });

      expect(result).toEqual({
         ok: false,
         code: "TEST_ANNOUNCEMENT_FAILED",
         message:
            "Could not send a Discord DM. Allow direct messages from server members in Discord and try again.",
      });
      expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
   });

   it("delegates event enable toggles", async () => {
      const result = await setAnnouncementKindEnabledAction({
         kind: "CHALLENGE_STARTED",
         enabled: false,
      });

      expect(result).toEqual({ ok: true, data: view });
      expect(mocks.repo.setAnnouncementKindEnabled).toHaveBeenCalledWith(
         "CHALLENGE_STARTED",
         false,
         actor
      );
      expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/announcements");
   });

   it("rejects invalid toggle input", async () => {
      const result = await setAnnouncementKindEnabledAction({
         kind: "NOT_A_KIND",
         enabled: false,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("INVALID_INPUT");
   });

   it("delegates the global announcements switch", async () => {
      const result = await setAnnouncementsEnabledAction({ enabled: false });
      expect(result).toEqual({ ok: true, data: view });
      expect(mocks.repo.setAnnouncementsEnabled).toHaveBeenCalledWith(
         false,
         actor
      );
   });

   it("passes reminder lead hours through the schedule action", async () => {
      const result = await saveAnnouncementScheduleAction({
         createdLeadSec: 0,
         startedOffsetSec: -43200,
         endedOffsetSec: 0,
         enrollmentReminderLeadHours: 24,
      });
      expect(result).toEqual({ ok: true, data: view });
      expect(mocks.repo.saveAnnouncementSchedule).toHaveBeenCalledWith(
         {
            createdLeadSec: 0,
            startedOffsetSec: -43200,
            endedOffsetSec: 0,
            enrollmentReminderLeadHours: 24,
         },
         actor
      );
   });

   it("delegates Settings save with default channel only", async () => {
      const input = { channelId: "1503063279423979551" };
      const result = await saveAnnouncementSetupAction(input);
      expect(result).toEqual({ ok: true, data: view });
      expect(mocks.repo.saveAnnouncementSetup).toHaveBeenCalledWith(
         input,
         actor
      );
   });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
   const tx = {
      announcementTemplate: {
         findFirst: vi.fn(),
         findMany: vi.fn(),
         create: vi.fn(),
         update: vi.fn(),
         updateMany: vi.fn(),
      },
      announcementSchedule: {
         findUnique: vi.fn(),
         upsert: vi.fn(),
      },
      yptCronSettings: {
         findUnique: vi.fn(),
         upsert: vi.fn(),
      },
      announcementOutbox: {
         createMany: vi.fn(),
      },
   };

   return {
      tx,
      prisma: {
         $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) =>
            callback(tx)
         ),
      },
      recordAuditEvent: vi.fn(),
      resetYptSettingsCache: vi.fn(),
      openDirectMessageChannel: vi.fn(),
      sendChannelMessage: vi.fn(),
   };
});

vi.mock("@/core/db", () => ({ prisma: mocks.prisma }));
vi.mock("@/features/audit/data/audit-log.repository", () => ({
   recordAuditEvent: mocks.recordAuditEvent,
}));
vi.mock("@/features/ypt-settings/data/ypt-settings.repository", () => ({
   resetYptSettingsCache: mocks.resetYptSettingsCache,
}));
vi.mock("@holdmetoit/discord", async (importOriginal) => {
   const actual = await importOriginal<typeof import("@holdmetoit/discord")>();
   return {
      ...actual,
      openDirectMessageChannel: mocks.openDirectMessageChannel,
      sendChannelMessage: mocks.sendChannelMessage,
   };
});

import {
   saveAnnouncementSchedule,
   saveAnnouncementSetup,
   saveAnnouncementTemplate,
   sendTestAnnouncement,
   setAnnouncementKindEnabled,
   setAnnouncementsEnabled,
} from "./announcement.repository";

const actor = {
   id: "admin-1",
   username: "host",
   displayName: "Host",
};

beforeEach(() => {
   vi.clearAllMocks();
   mocks.tx.announcementTemplate.findFirst.mockReset();
   mocks.tx.announcementTemplate.findMany.mockReset();
   mocks.tx.announcementTemplate.create.mockReset();
   mocks.tx.announcementTemplate.update.mockReset();
   mocks.tx.announcementTemplate.updateMany.mockReset();
   mocks.tx.announcementSchedule.findUnique.mockReset();
   mocks.tx.announcementSchedule.upsert.mockReset();
   mocks.tx.yptCronSettings.findUnique.mockReset();
   mocks.tx.yptCronSettings.upsert.mockReset();
   mocks.openDirectMessageChannel.mockReset();
   mocks.sendChannelMessage.mockReset();
   mocks.tx.announcementTemplate.update.mockImplementation(
      async ({ data }) => data
   );
   mocks.tx.announcementTemplate.create.mockImplementation(
      async ({ data }) => ({ id: "created-row", ...data })
   );
   mocks.tx.announcementTemplate.updateMany.mockResolvedValue({ count: 1 });
});

describe("saveAnnouncementTemplate", () => {
   it("preserves a disabled row when enabled is omitted", async () => {
      mocks.tx.announcementTemplate.findFirst.mockResolvedValue({
         id: "row-1",
         enabled: false,
      });

      await saveAnnouncementTemplate(
         {
            kind: "CHALLENGE_STARTED",
            format: null,
            title: "New title",
            body: "New body",
            channelId: null,
         },
         actor
      );

      expect(mocks.tx.announcementTemplate.update).toHaveBeenCalledWith(
         expect.objectContaining({
            where: { id: "row-1" },
            data: expect.objectContaining({ enabled: false }),
         })
      );
   });

   it("inherits the shared row's disabled state when creating a format override", async () => {
      mocks.tx.announcementTemplate.findFirst
         .mockResolvedValueOnce(null)
         .mockResolvedValueOnce({ enabled: false });

      await saveAnnouncementTemplate(
         {
            kind: "CHALLENGE_STARTED",
            format: "SOLOS",
            title: "Solos title",
            body: "Solos body",
         },
         actor
      );

      expect(mocks.tx.announcementTemplate.create).toHaveBeenCalledWith(
         expect.objectContaining({
            data: expect.objectContaining({
               format: "SOLOS",
               enabled: false,
            }),
         })
      );
   });

   it("normalizes reminder format to shared", async () => {
      mocks.tx.announcementTemplate.findFirst.mockResolvedValue(null);

      await saveAnnouncementTemplate(
         {
            kind: "ENROLLMENT_REMINDER",
            format: "SOLOS",
            title: "Reminder",
            body: "Enroll now",
         },
         actor
      );

      expect(mocks.tx.announcementTemplate.findFirst).toHaveBeenCalledWith(
         expect.objectContaining({
            where: expect.objectContaining({ format: null }),
         })
      );
      expect(mocks.tx.announcementTemplate.create).toHaveBeenCalledWith(
         expect.objectContaining({
            data: expect.objectContaining({ format: null }),
         })
      );
   });
});

describe("setAnnouncementKindEnabled", () => {
   it("normalizes all global rows for the kind and audits", async () => {
      mocks.tx.announcementTemplate.findMany.mockResolvedValue([
         { id: "shared", format: null, enabled: true },
         { id: "solos", format: "SOLOS", enabled: true },
         { id: "global-ended", kind: "CHALLENGE_ENDED", enabled: true },
      ]);

      await setAnnouncementKindEnabled("CHALLENGE_STARTED", false, actor);

      expect(mocks.tx.announcementTemplate.updateMany).toHaveBeenCalledWith({
         where: { kind: "CHALLENGE_STARTED", challengeId: null },
         data: { enabled: false, updatedById: "admin-1" },
      });
      expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
         expect.objectContaining({
            actionType: "ANNOUNCEMENT_TEMPLATE_UPDATED",
            targetEntityId: "shared",
            newValue: { kind: "CHALLENGE_STARTED", enabled: false },
         }),
         expect.any(Object)
      );
   });

   it("creates a disabled shared row when turning off a kind with no rows", async () => {
      mocks.tx.announcementTemplate.findMany.mockResolvedValue([]);

      await setAnnouncementKindEnabled("CHALLENGE_CREATED", false, actor);

      expect(mocks.tx.announcementTemplate.create).toHaveBeenCalledWith(
         expect.objectContaining({
            data: expect.objectContaining({
               kind: "CHALLENGE_CREATED",
               format: null,
               enabled: false,
            }),
         })
      );
      expect(mocks.tx.announcementTemplate.updateMany).toHaveBeenCalled();
   });

   it("does nothing when enabling a kind with no rows", async () => {
      mocks.tx.announcementTemplate.findMany.mockResolvedValue([]);

      await setAnnouncementKindEnabled("CHALLENGE_CREATED", true, actor);

      expect(mocks.tx.announcementTemplate.updateMany).not.toHaveBeenCalled();
      expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
   });
});

describe("saveAnnouncementSchedule", () => {
   it("saves schedule offsets and reminder lead hours together", async () => {
      mocks.tx.announcementSchedule.findUnique.mockResolvedValue(null);
      mocks.tx.announcementSchedule.upsert.mockImplementation(
         async ({ data }) => data
      );
      mocks.tx.yptCronSettings.upsert.mockResolvedValue({});

      await saveAnnouncementSchedule(
         {
            createdLeadSec: 0,
            startedOffsetSec: -43200,
            endedOffsetSec: 0,
            enrollmentReminderLeadHours: 24,
         },
         actor
      );

      expect(mocks.tx.yptCronSettings.upsert).toHaveBeenCalledWith(
         expect.objectContaining({
            where: { id: "default" },
            update: expect.objectContaining({
               enrollmentReminderLeadHours: 24,
               updatedById: "admin-1",
            }),
         })
      );
      expect(mocks.tx.announcementSchedule.upsert).toHaveBeenCalledWith(
         expect.objectContaining({
            update: expect.objectContaining({
               createdLeadSec: 0,
               startedOffsetSec: -43200,
               endedOffsetSec: 0,
            }),
         })
      );
      expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
         expect.objectContaining({
            actionType: "ANNOUNCEMENT_SCHEDULE_UPDATED",
            newValue: expect.objectContaining({
               enrollmentReminderLeadHours: 24,
            }),
         }),
         expect.any(Object)
      );
      expect(mocks.resetYptSettingsCache).toHaveBeenCalled();
   });
});

describe("setAnnouncementsEnabled", () => {
   it("sets both legacy kill switches in one transaction", async () => {
      mocks.tx.yptCronSettings.findUnique.mockResolvedValue({
         announcementsEnabled: true,
      });
      mocks.tx.announcementSchedule.findUnique.mockResolvedValue({
         enabled: true,
      });
      mocks.tx.yptCronSettings.upsert.mockResolvedValue({});
      mocks.tx.announcementSchedule.upsert.mockResolvedValue({});

      await setAnnouncementsEnabled(false, actor);

      expect(mocks.tx.yptCronSettings.upsert).toHaveBeenCalledWith(
         expect.objectContaining({
            update: expect.objectContaining({ announcementsEnabled: false }),
         })
      );
      expect(mocks.tx.announcementSchedule.upsert).toHaveBeenCalledWith(
         expect.objectContaining({
            update: expect.objectContaining({ enabled: false }),
         })
      );
      expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
         expect.objectContaining({
            actionType: "ANNOUNCEMENT_SETTINGS_UPDATED",
            newValue: { enabled: false },
         }),
         expect.any(Object)
      );
      expect(mocks.resetYptSettingsCache).toHaveBeenCalled();
   });
});

describe("saveAnnouncementSetup", () => {
   it("saves default channel without touching enabled or role config", async () => {
      mocks.tx.yptCronSettings.findUnique.mockResolvedValue({
         announcementChannelId: "old-channel",
         announcementsEnabled: true,
      });
      mocks.tx.yptCronSettings.upsert.mockResolvedValue({
         announcementChannelId: "1503063279423979551",
         announcementsEnabled: true,
      });

      await saveAnnouncementSetup(
         {
            channelId: "1503063279423979551",
         },
         actor
      );

      expect(mocks.tx.yptCronSettings.upsert).toHaveBeenCalledWith(
         expect.objectContaining({
            update: {
               announcementChannelId: "1503063279423979551",
               updatedById: "admin-1",
            },
         })
      );
      expect(
         mocks.tx.yptCronSettings.upsert.mock.calls[0]?.[0]
      ).not.toHaveProperty("update.announcementsEnabled");
      expect(mocks.recordAuditEvent).toHaveBeenCalledTimes(1);
      expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
         expect.objectContaining({
            actionType: "ANNOUNCEMENT_SETTINGS_UPDATED",
         }),
         expect.any(Object)
      );
      expect(mocks.resetYptSettingsCache).toHaveBeenCalled();
   });
});

describe("sendTestAnnouncement", () => {
   it("opens the admin DM channel once and sends the test message there", async () => {
      mocks.openDirectMessageChannel.mockResolvedValue({
         success: true,
         channelId: "dm-channel-1",
      });
      mocks.sendChannelMessage.mockResolvedValue({
         success: true,
         messageId: "msg-1",
         channelId: "dm-channel-1",
      });

      const result = await sendTestAnnouncement({
         discordUserId: "300000000000000001",
         title: "Test title",
         body: "Hello world",
      });

      expect(result).toEqual({ success: true });
      expect(mocks.openDirectMessageChannel).toHaveBeenCalledWith(
         "300000000000000001"
      );
      expect(mocks.sendChannelMessage).toHaveBeenCalledWith(
         expect.objectContaining({
            channelId: "dm-channel-1",
         })
      );
      expect(mocks.sendChannelMessage.mock.calls[0]?.[0]?.content).toContain(
         "Test title"
      );
      expect(mocks.sendChannelMessage.mock.calls[0]?.[0]?.content).toContain(
         "Hello world"
      );
   });

   it("returns an error when the DM channel cannot be opened", async () => {
      mocks.openDirectMessageChannel.mockResolvedValue({
         success: false,
         error: "Discord API error (403): Cannot send messages to this user",
      });

      const result = await sendTestAnnouncement({
         discordUserId: "300000000000000001",
         title: "Test title",
         body: "Hello world",
      });

      expect(result).toEqual({
         success: false,
         error: "Discord API error (403): Cannot send messages to this user",
      });
      expect(mocks.sendChannelMessage).not.toHaveBeenCalled();
   });
});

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
         announcementTemplate: { findMany: vi.fn() },
         announcementSchedule: { findUnique: vi.fn() },
         announcementOutbox: {
            create: vi.fn(),
            createMany: vi.fn(),
            findFirst: vi.fn(),
            findMany: vi.fn(),
            findUnique: vi.fn(),
            updateMany: vi.fn(),
            deleteMany: vi.fn(),
         },
         yptCronSettings: { findUnique: vi.fn() },
         challenge: { findUnique: vi.fn(), findMany: vi.fn() },
         challengeParticipant: { findMany: vi.fn() },
      },
      recordAuditEvent: vi.fn(),
      resetYptSettingsCache: vi.fn(),
      openDirectMessageChannel: vi.fn(),
      sendChannelMessage: vi.fn(),
      buildChallengeAnnouncementVars: vi.fn(),
   };
});

vi.mock("@/core/db", () => ({ prisma: mocks.prisma }));
vi.mock("@/features/announcements/data/announcement-vars", () => ({
   buildChallengeAnnouncementVars: mocks.buildChallengeAnnouncementVars,
}));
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
   acceptPendingTeamFormationAnnouncement,
   createPendingTeamFormationAnnouncement,
   declinePendingTeamFormationAnnouncement,
   getAnnouncementAdminView,
   getPendingTeamFormationAnnouncement,
   requeueAnnouncement,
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
   mocks.prisma.announcementTemplate.findMany.mockReset();
   mocks.prisma.announcementOutbox.create.mockReset();
   mocks.prisma.announcementOutbox.createMany.mockReset();
   mocks.prisma.announcementOutbox.findFirst.mockReset();
   mocks.prisma.announcementOutbox.updateMany.mockReset();
   mocks.prisma.announcementOutbox.deleteMany.mockReset();
   mocks.prisma.yptCronSettings.findUnique.mockReset();
   mocks.prisma.challenge.findUnique.mockReset();
   mocks.prisma.challengeParticipant.findMany.mockReset();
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
   it("saves schedule offsets without touching YPT reminder settings", async () => {
      mocks.tx.announcementSchedule.findUnique.mockResolvedValue(null);
      mocks.tx.announcementSchedule.upsert.mockImplementation(
         async ({ data }) => data
      );

      await saveAnnouncementSchedule(
         {
            createdLeadSec: 0,
            startedOffsetSec: -43200,
            endedOffsetSec: 0,
         },
         actor
      );

      expect(mocks.tx.yptCronSettings.upsert).not.toHaveBeenCalled();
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
         }),
         expect.any(Object)
      );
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

describe("pending team formation announcements", () => {
   const channelId = "1503063279423979551";

   function setupEnabledEntry() {
      mocks.prisma.announcementTemplate.findMany.mockResolvedValue([]);
      mocks.prisma.yptCronSettings.findUnique.mockResolvedValue({
         announcementChannelId: channelId,
      });
   }

   it("creates a pending outbox row with a 60-second acceptReadyAt", async () => {
      setupEnabledEntry();
      mocks.prisma.announcementOutbox.create.mockImplementation(
         async ({ data }: { data: { acceptReadyAt: Date } }) => ({
            id: "out-1",
            acceptReadyAt: data.acceptReadyAt,
         })
      );

      const result = await createPendingTeamFormationAnnouncement({
         challengeId: "chal-1",
         vars: { CHALLENGE_NAME: "Winter Grind" },
         format: "TEAM_VS_TEAM",
      });

      expect(result).not.toBeNull();
      expect(result!.id).toBe("out-1");
      expect(result!.remainingMs).toBeGreaterThan(59_000);
      expect(result!.remainingMs).toBeLessThanOrEqual(60_000);
      expect(mocks.prisma.announcementOutbox.create).toHaveBeenCalledWith(
         expect.objectContaining({
            data: expect.objectContaining({
               channelId,
               dedupeKey: "teamformed:chal-1",
               status: "PENDING",
               acceptReadyAt: expect.any(Date),
            }),
         })
      );
   });

   it("returns null when no default channel resolves", async () => {
      mocks.prisma.announcementTemplate.findMany.mockResolvedValue([]);
      mocks.prisma.yptCronSettings.findUnique.mockResolvedValue(null);

      const result = await createPendingTeamFormationAnnouncement({
         challengeId: "chal-1",
         vars: {},
         format: "TEAM_VS_TEAM",
      });

      expect(result).toBeNull();
      expect(mocks.prisma.announcementOutbox.create).not.toHaveBeenCalled();
   });

   it("returns the existing pending row on a dedupe conflict", async () => {
      setupEnabledEntry();
      const readyAt = new Date(Date.now() + 15_000);
      mocks.prisma.announcementOutbox.create.mockRejectedValue({
         code: "P2002",
      });
      mocks.prisma.announcementOutbox.findFirst.mockResolvedValue({
         id: "out-existing",
         acceptReadyAt: readyAt,
      });

      const result = await createPendingTeamFormationAnnouncement({
         challengeId: "chal-1",
         vars: {},
         format: "TEAM_VS_TEAM",
      });

      expect(result?.id).toBe("out-existing");
      expect(result?.remainingMs).toBeGreaterThan(0);
      expect(result?.remainingMs).toBeLessThanOrEqual(15_000);
   });

   it("returns the pending announcement with remaining cooldown", async () => {
      mocks.prisma.announcementOutbox.findFirst.mockResolvedValue({
         id: "out-1",
         acceptReadyAt: new Date(Date.now() + 25_000),
      });

      const result = await getPendingTeamFormationAnnouncement("chal-1");

      expect(result?.id).toBe("out-1");
      expect(result?.remainingMs).toBeGreaterThan(24_000);
      expect(result?.remainingMs).toBeLessThanOrEqual(25_000);
      expect(mocks.prisma.announcementOutbox.findFirst).toHaveBeenCalledWith(
         expect.objectContaining({
            where: expect.objectContaining({
               kind: "TEAM_FORMATION_DONE",
               challengeId: "chal-1",
               status: "PENDING",
               acceptReadyAt: { not: null },
               claimedAt: null,
            }),
         })
      );
   });

   it("returns null when no pending announcement exists", async () => {
      mocks.prisma.announcementOutbox.findFirst.mockResolvedValue(null);
      await expect(
         getPendingTeamFormationAnnouncement("chal-1")
      ).resolves.toBeNull();
   });

   it("rejects accepting when no pending row exists", async () => {
      mocks.prisma.announcementOutbox.findFirst.mockResolvedValue(null);
      await expect(
         acceptPendingTeamFormationAnnouncement("chal-1")
      ).resolves.toMatchObject({ ok: false, code: "NOT_FOUND" });
   });

   it("accepts immediately while the cooldown is still active", async () => {
      mocks.prisma.announcementOutbox.findFirst.mockResolvedValue({
         id: "out-1",
         acceptReadyAt: new Date(Date.now() + 5_000),
      });
      mocks.prisma.challenge.findUnique.mockResolvedValue({
         id: "chal-1",
         format: "TEAM_VS_TEAM",
         isDeleted: false,
         resultsLockedAt: null,
      });
      mocks.prisma.challengeParticipant.findMany.mockResolvedValue([
         { teamId: "team-1" },
         { teamId: "team-2" },
      ]);
      mocks.prisma.announcementOutbox.updateMany.mockResolvedValue({
         count: 1,
      });

      const result = await acceptPendingTeamFormationAnnouncement("chal-1");

      expect(result).toEqual({ ok: true });
      expect(mocks.prisma.announcementOutbox.updateMany).toHaveBeenCalledWith({
         where: {
            id: "out-1",
            status: "PENDING",
            acceptReadyAt: { not: null },
            claimedAt: null,
         },
         data: { acceptReadyAt: null },
      });
   });

   it("removes the pending row when the roster is no longer complete", async () => {
      mocks.prisma.announcementOutbox.findFirst.mockResolvedValue({
         id: "out-1",
         acceptReadyAt: new Date(Date.now() - 1_000),
      });
      mocks.prisma.challenge.findUnique.mockResolvedValue({
         id: "chal-1",
         format: "DUOS",
         isDeleted: false,
         resultsLockedAt: null,
      });
      mocks.prisma.challengeParticipant.findMany.mockResolvedValue([
         { teamId: "team-1" },
         { teamId: null },
      ]);
      mocks.prisma.announcementOutbox.deleteMany.mockResolvedValue({
         count: 1,
      });

      const result = await acceptPendingTeamFormationAnnouncement("chal-1");

      expect(result).toMatchObject({
         ok: false,
         code: "ROSTER_INCOMPLETE",
      });
      expect(mocks.prisma.announcementOutbox.deleteMany).toHaveBeenCalledWith({
         where: {
            id: "out-1",
            acceptReadyAt: { not: null },
            claimedAt: null,
         },
      });
      expect(mocks.prisma.announcementOutbox.updateMany).not.toHaveBeenCalled();
   });

   it("accepts and clears acceptReadyAt for a complete roster", async () => {
      mocks.prisma.announcementOutbox.findFirst.mockResolvedValue({
         id: "out-1",
         acceptReadyAt: new Date(Date.now() - 1_000),
      });
      mocks.prisma.challenge.findUnique.mockResolvedValue({
         id: "chal-1",
         format: "TEAM_VS_TEAM",
         isDeleted: false,
         resultsLockedAt: null,
      });
      mocks.prisma.challengeParticipant.findMany.mockResolvedValue([
         { teamId: "team-1" },
         { teamId: "team-2" },
      ]);
      mocks.prisma.announcementOutbox.updateMany.mockResolvedValue({
         count: 1,
      });

      const result = await acceptPendingTeamFormationAnnouncement("chal-1");

      expect(result).toEqual({ ok: true });
      expect(mocks.prisma.announcementOutbox.updateMany).toHaveBeenCalledWith({
         where: {
            id: "out-1",
            status: "PENDING",
            acceptReadyAt: { not: null },
            claimedAt: null,
         },
         data: { acceptReadyAt: null },
      });
   });

   it("declines by keeping a skipped tombstone row that holds the dedupe key", async () => {
      mocks.prisma.announcementOutbox.updateMany.mockResolvedValue({
         count: 1,
      });

      const result = await declinePendingTeamFormationAnnouncement("chal-1");

      expect(result).toEqual({ declined: true });
      expect(mocks.prisma.announcementOutbox.updateMany).toHaveBeenCalledWith({
         where: {
            kind: "TEAM_FORMATION_DONE",
            challengeId: "chal-1",
            status: "PENDING",
            acceptReadyAt: { not: null },
            claimedAt: null,
         },
         data: {
            status: "SKIPPED",
            lastError: "Declined by admin",
            acceptReadyAt: null,
         },
      });
      expect(mocks.prisma.announcementOutbox.deleteMany).not.toHaveBeenCalled();
   });

   it("returns declined false when no pending row exists", async () => {
      mocks.prisma.announcementOutbox.updateMany.mockResolvedValue({
         count: 0,
      });

      await expect(
         declinePendingTeamFormationAnnouncement("chal-1")
      ).resolves.toEqual({ declined: false });
   });
});

describe("admin announcement view and retry", () => {
   const updatedTemplate = {
      id: "tpl-1",
      kind: "CHALLENGE_CREATED",
      format: null,
      challengeId: null,
      enabled: true,
      channelId: "1503063279423979551",
      title: "Updated {CHALLENGE_NAME}",
      body: "Updated body copy",
      color: null,
      updatedAt: new Date("2027-01-02T11:55:11.000Z"),
   };

   function mockRequeueRebuild(status: "SENT" | "FAILED" | "SKIPPED") {
      mocks.prisma.announcementOutbox.findUnique.mockResolvedValue({
         status,
         kind: "CHALLENGE_CREATED",
         challengeId: "chal-1",
      });
      mocks.prisma.challenge.findUnique.mockResolvedValue({
         format: "TEAM_VS_TEAM",
      });
      mocks.buildChallengeAnnouncementVars.mockResolvedValue({
         CHALLENGE_NAME: "Winter Grind",
      });
      mocks.prisma.announcementTemplate.findMany.mockResolvedValue([
         updatedTemplate,
      ]);
      mocks.prisma.yptCronSettings.findUnique.mockResolvedValue(null);
      mocks.prisma.announcementOutbox.updateMany.mockResolvedValue({
         count: 1,
      });
   }

   it("includes challenge titles for outbox rows", async () => {
      mocks.prisma.announcementTemplate.findMany.mockResolvedValue([]);
      mocks.prisma.announcementSchedule.findUnique.mockResolvedValue(null);
      mocks.prisma.yptCronSettings.findUnique.mockResolvedValue(null);
      mocks.prisma.announcementOutbox.findMany.mockResolvedValue([
         {
            id: "out-1",
            kind: "CHALLENGE_CREATED",
            challengeId: "chal-1",
            channelId: "c1",
            status: "SENT",
            attempts: 1,
            lastError: null,
            dedupeKey: "created:chal-1",
            sentAt: new Date("2027-01-02T10:00:05.000Z"),
            messageId: "m1",
            createdAt: new Date("2027-01-02T10:00:00.000Z"),
            acceptReadyAt: null,
         },
      ]);
      mocks.prisma.challenge.findMany.mockResolvedValue([
         { id: "chal-1", title: "Winter Grind" },
      ]);

      const view = await getAnnouncementAdminView();

      expect(view.outbox[0]?.challengeTitle).toBe("Winter Grind");
      expect(mocks.prisma.challenge.findMany).toHaveBeenCalledWith({
         where: { id: { in: ["chal-1"] } },
         select: { id: true, title: true },
      });
   });

   it("rebuilds the payload from the current template and resets delivery progress on retry", async () => {
      mockRequeueRebuild("SENT");

      await expect(requeueAnnouncement("out-1", actor)).resolves.toBe(true);

      expect(mocks.prisma.announcementOutbox.updateMany).toHaveBeenCalledWith({
         where: { id: "out-1", status: "SENT" },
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
            channelId: "1503063279423979551",
            payload: {
               version: 1,
               kind: "CHALLENGE_CREATED",
               title: "Updated Winter Grind",
               description: "Updated body copy",
            },
         },
      });
      expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
         expect.objectContaining({
            actionType: "ANNOUNCEMENT_REQUEUED",
            newValue: { status: "PENDING", resend: true },
            auditReason: "Admin requested a resend of a sent announcement",
         })
      );
   });

   it("rebuilds the payload and resets progress when retrying a FAILED row", async () => {
      mockRequeueRebuild("FAILED");

      await expect(requeueAnnouncement("out-2", actor)).resolves.toBe(true);

      expect(mocks.prisma.announcementOutbox.updateMany).toHaveBeenCalledWith({
         where: { id: "out-2", status: "FAILED" },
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
            channelId: "1503063279423979551",
            payload: {
               version: 1,
               kind: "CHALLENGE_CREATED",
               title: "Updated Winter Grind",
               description: "Updated body copy",
            },
         },
      });
   });

   it("rejects retrying when the template is disabled or has no channel", async () => {
      mockRequeueRebuild("SENT");
      mocks.prisma.announcementTemplate.findMany.mockResolvedValue([
         { ...updatedTemplate, enabled: false },
      ]);

      await expect(requeueAnnouncement("out-1", actor)).resolves.toBe(false);
      expect(mocks.prisma.announcementOutbox.updateMany).not.toHaveBeenCalled();
   });

   it("rejects retrying a PENDING row", async () => {
      mocks.prisma.announcementOutbox.findUnique.mockResolvedValue({
         status: "PENDING",
      });

      await expect(requeueAnnouncement("out-3", actor)).resolves.toBe(false);
      expect(mocks.prisma.announcementOutbox.updateMany).not.toHaveBeenCalled();
   });

   it("allows retrying a declined team-formation tombstone", async () => {
      mocks.prisma.announcementOutbox.findUnique.mockResolvedValue({
         status: "SKIPPED",
         kind: "TEAM_FORMATION_DONE",
         challengeId: "chal-1",
         lastError: "Declined by admin",
      });
      mocks.prisma.challenge.findUnique.mockResolvedValue({
         format: "TEAM_VS_TEAM",
      });
      mocks.buildChallengeAnnouncementVars.mockResolvedValue({
         CHALLENGE_NAME: "Winter Grind",
      });
      mocks.prisma.announcementTemplate.findMany.mockResolvedValue([
         {
            ...updatedTemplate,
            kind: "TEAM_FORMATION_DONE",
            title: "Teams formed for {CHALLENGE_NAME}",
            body: "Roster ready",
         },
      ]);
      mocks.prisma.yptCronSettings.findUnique.mockResolvedValue(null);
      mocks.prisma.announcementOutbox.updateMany.mockResolvedValue({
         count: 1,
      });

      await expect(requeueAnnouncement("out-4", actor)).resolves.toBe(true);

      expect(mocks.prisma.announcementOutbox.updateMany).toHaveBeenCalledWith({
         where: { id: "out-4", status: "SKIPPED" },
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
            channelId: "1503063279423979551",
            payload: {
               version: 1,
               kind: "TEAM_FORMATION_DONE",
               title: "Teams formed for Winter Grind",
               description: "Roster ready",
            },
         },
      });
      expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
         expect.objectContaining({
            actionType: "ANNOUNCEMENT_REQUEUED",
            auditReason:
               "Admin re-queued a declined team formation announcement",
         })
      );
   });
});

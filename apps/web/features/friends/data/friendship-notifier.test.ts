import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/core/db";
import { getServerEnv } from "@/core/env/server";
import { requestDiscord, sendChannelMessage } from "@holdmetoit/discord";
import { notifyFriendshipDecision } from "./friendship-notifier";
import type { FriendshipDecision } from "../domain/friendship.types";

const log = vi.hoisted(() => ({
   debug: vi.fn(),
   info: vi.fn(),
   warn: vi.fn(),
   error: vi.fn(),
}));

vi.mock("@/core/db", () => ({
   prisma: { user: { findMany: vi.fn() } },
}));
vi.mock("@/core/env/server", () => ({ getServerEnv: vi.fn() }));
vi.mock("@/core/observability/logger", () => ({
   createLogger: () => log,
   logEvents: {
      friendNotificationSkipped: "friends.notification_skipped",
      friendNotificationFailed: "friends.notification_failed",
   },
}));
vi.mock("@holdmetoit/discord", () => ({
   requestDiscord: vi.fn(),
   sendChannelMessage: vi.fn(),
   formatDiscordError: (e: unknown) =>
      `formatted: ${e instanceof Error ? e.message : String(e)}`,
}));

const requestSent: FriendshipDecision = {
   ok: true,
   outcome: "REQUEST_SENT",
   mutation: {
      type: "CREATE",
      senderId: "alice",
      receiverId: "bob",
      status: "PENDING",
   },
};
const accepted: FriendshipDecision = {
   ok: true,
   outcome: "ACCEPTED",
   mutation: {
      type: "UPDATE",
      senderId: "alice",
      receiverId: "bob",
      status: "ACCEPTED",
      declinedAt: null,
      reciprocalBlock: false,
      declinedRequesterId: null,
   },
};

const alice = {
   id: "alice",
   discordId: "111",
   username: "alice",
   displayName: "Alice",
};
const bob = {
   id: "bob",
   discordId: "222",
   username: "bob",
   displayName: "Bob",
};

describe("notifyFriendshipDecision", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(getServerEnv).mockReturnValue({
         DISCORD_BOT_TOKEN: "token",
         AUTH_URL: "https://hold.example",
      } as never);
      vi.mocked(prisma.user.findMany).mockResolvedValue([alice, bob] as never);
      vi.mocked(requestDiscord).mockResolvedValue({ id: "dm_channel_1" });
      vi.mocked(sendChannelMessage).mockResolvedValue({
         success: true,
         messageId: "m1",
         channelId: "dm_channel_1",
      });
   });

   it("DMs the receiver when a request is sent", async () => {
      const result = await notifyFriendshipDecision(requestSent);

      expect(result).toEqual({ status: "SENT", kind: "REQUEST_RECEIVED" });
      // opens a DM with BOB's Discord id (not Alice's)
      expect(requestDiscord).toHaveBeenCalledWith("/users/@me/channels", {
         method: "POST",
         body: { recipient_id: "222" },
      });
      const sent = vi.mocked(sendChannelMessage).mock.calls[0][0];
      expect(sent.channelId).toBe("dm_channel_1");
      expect(sent.embeds?.[0]).toMatchObject({
         title: "New friend request",
         url: "https://hold.example/friends",
      });
      expect(sent.embeds?.[0].description).toContain("**Alice**");
   });

   it("DMs the original sender when the request is accepted", async () => {
      const result = await notifyFriendshipDecision(accepted);

      expect(result).toEqual({ status: "SENT", kind: "REQUEST_ACCEPTED" });
      expect(requestDiscord).toHaveBeenCalledWith("/users/@me/channels", {
         method: "POST",
         body: { recipient_id: "111" },
      });
      const sent = vi.mocked(sendChannelMessage).mock.calls[0][0];
      expect(sent.embeds?.[0].description).toContain("**Bob** accepted");
      expect(sent.embeds?.[0].url).toBe("https://hold.example/@bob");
   });

   it("looks up only the two users involved", async () => {
      await notifyFriendshipDecision(requestSent);

      expect(prisma.user.findMany).toHaveBeenCalledWith({
         where: { id: { in: ["bob", "alice"] } },
         select: {
            id: true,
            discordId: true,
            username: true,
            displayName: true,
         },
      });
   });

   it("skips decisions that never notify, without touching the DB or Discord", async () => {
      const results = await Promise.all([
         notifyFriendshipDecision({ ok: false, reason: "NOT_FOUND" }),
         notifyFriendshipDecision({
            ok: true,
            outcome: "DECLINED",
            mutation: {
               type: "UPDATE",
               senderId: "alice",
               receiverId: "bob",
               status: "DECLINED",
               declinedAt: new Date(),
               reciprocalBlock: false,
               declinedRequesterId: null,
            },
         }),
         notifyFriendshipDecision({
            ok: true,
            outcome: "BLOCKED",
            mutation: { type: "NOOP" },
         }),
      ]);

      for (const result of results) {
         expect(result).toEqual({
            status: "SKIPPED",
            reason: "NOT_APPLICABLE",
         });
      }
      expect(prisma.user.findMany).not.toHaveBeenCalled();
      expect(requestDiscord).not.toHaveBeenCalled();
   });

   it("skips quietly when no bot token is configured", async () => {
      vi.mocked(getServerEnv).mockReturnValue({} as never);

      expect(await notifyFriendshipDecision(requestSent)).toEqual({
         status: "SKIPPED",
         reason: "NO_BOT_TOKEN",
      });
      expect(requestDiscord).not.toHaveBeenCalled();
      expect(log.warn).not.toHaveBeenCalled();
   });

   it("skips when the recipient has no Discord id", async () => {
      vi.mocked(prisma.user.findMany).mockResolvedValue([
         alice,
         { ...bob, discordId: null },
      ] as never);

      expect(await notifyFriendshipDecision(requestSent)).toEqual({
         status: "SKIPPED",
         reason: "NO_DISCORD_ID",
      });
      expect(requestDiscord).not.toHaveBeenCalled();
   });

   it("skips when a user cannot be found", async () => {
      vi.mocked(prisma.user.findMany).mockResolvedValue([alice] as never);

      expect(await notifyFriendshipDecision(requestSent)).toEqual({
         status: "SKIPPED",
         reason: "USER_NOT_FOUND",
      });
   });

   it("treats a recipient with DMs closed as a quiet skip, not a failure", async () => {
      vi.mocked(sendChannelMessage).mockResolvedValue({
         success: false,
         error: "Discord API error (403): Cannot send messages to this user",
      });

      expect(await notifyFriendshipDecision(requestSent)).toEqual({
         status: "SKIPPED",
         reason: "DMS_CLOSED",
      });
      expect(log.info).toHaveBeenCalledTimes(1);
      expect(log.warn).not.toHaveBeenCalled();
   });

   it("warns and returns FAILED when Discord rejects the message", async () => {
      vi.mocked(sendChannelMessage).mockResolvedValue({
         success: false,
         error: "Discord API error (500): oops",
      });

      expect(await notifyFriendshipDecision(requestSent)).toEqual({
         status: "FAILED",
         error: "Discord API error (500): oops",
      });
      expect(log.warn).toHaveBeenCalledTimes(1);
   });

   it("never throws, even when the DM channel call or DB lookup explodes", async () => {
      vi.mocked(requestDiscord).mockRejectedValue(new Error("network down"));
      expect(await notifyFriendshipDecision(requestSent)).toEqual({
         status: "FAILED",
         error: "formatted: network down",
      });

      vi.mocked(prisma.user.findMany).mockRejectedValue(new Error("db down"));
      expect(await notifyFriendshipDecision(requestSent)).toMatchObject({
         status: "FAILED",
      });
      expect(log.warn).toHaveBeenCalledTimes(2);
   });

   it("does not put names or message text in log context", async () => {
      vi.mocked(sendChannelMessage).mockResolvedValue({
         success: false,
         error: "Discord API error (500): oops",
      });

      await notifyFriendshipDecision(requestSent);

      const logged = JSON.stringify(log.warn.mock.calls);
      expect(logged).not.toContain("Alice");
      expect(logged).not.toContain("wants to be your friend");
   });
});

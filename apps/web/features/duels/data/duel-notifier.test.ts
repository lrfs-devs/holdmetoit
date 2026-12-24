import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/core/db";
import { sendDiscordDirectMessage } from "@/core/discord/direct-message";
import { getServerEnv } from "@/core/env/server";
import { notifyDuelResult } from "./duel-notifier";
import type { DuelSummary } from "../domain/duel.types";

const log = vi.hoisted(() => ({
   debug: vi.fn(),
   info: vi.fn(),
   warn: vi.fn(),
   error: vi.fn(),
}));

vi.mock("@/core/db", () => ({ prisma: { user: { findMany: vi.fn() } } }));
vi.mock("@/core/env/server", () => ({ getServerEnv: vi.fn() }));
vi.mock("@/core/discord/direct-message", () => ({
   sendDiscordDirectMessage: vi.fn(),
}));
vi.mock("@/core/observability/logger", () => ({
   createLogger: () => log,
   logEvents: {
      duelNotificationSkipped: "duels.notification_skipped",
      duelNotificationFailed: "duels.notification_failed",
   },
}));

const H = 3600;
const duel: DuelSummary = {
   id: "duel_1",
   challengerId: "alice",
   opponentId: "bob",
   durationDays: 2,
   targetSeconds: 10 * H,
   title: null,
   startAt: new Date("2026-12-21T00:00:00.000Z"),
   endAt: new Date("2026-12-22T23:59:59.999Z"),
   challengeId: "arena_1",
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

describe("notifyDuelResult", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(getServerEnv).mockReturnValue({
         DISCORD_BOT_TOKEN: "token",
         AUTH_URL: "https://hold.example",
      } as never);
      vi.mocked(prisma.user.findMany).mockResolvedValue([alice, bob] as never);
      vi.mocked(sendDiscordDirectMessage).mockResolvedValue({ status: "SENT" });
   });

   it("DMs the challenged person when an invite is sent", async () => {
      const result = await notifyDuelResult({ outcome: "INVITED", duel });

      expect(result).toEqual({ status: "SENT", kind: "INVITE_RECEIVED" });
      const call = vi.mocked(sendDiscordDirectMessage).mock.calls[0]?.[0];
      expect(call?.recipientDiscordId).toBe("222"); // Bob, not Alice
      expect(call?.embeds[0]).toMatchObject({
         title: "New duel invite",
         url: "https://hold.example/duels",
      });
      expect(call?.embeds[0]?.description).toContain("**Alice**");
   });

   it("DMs the challenger when their invite is accepted, linking to the arena", async () => {
      const result = await notifyDuelResult({ outcome: "ACCEPTED", duel });

      expect(result).toEqual({ status: "SENT", kind: "INVITE_ACCEPTED" });
      const call = vi.mocked(sendDiscordDirectMessage).mock.calls[0]?.[0];
      expect(call?.recipientDiscordId).toBe("111"); // Alice
      expect(call?.embeds[0]?.url).toBe(
         "https://hold.example/challenge/arena_1"
      );
      expect(call?.embeds[0]?.description).toContain("**Bob** accepted");
   });

   it("looks up only the two people involved", async () => {
      await notifyDuelResult({ outcome: "INVITED", duel });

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

   it.each(["DECLINED", "CANCELLED"] as const)(
      "stays silent for %s without touching the database or Discord",
      async (outcome) => {
         expect(await notifyDuelResult({ outcome, duel })).toEqual({
            status: "SKIPPED",
            reason: "NOT_APPLICABLE",
         });
         expect(prisma.user.findMany).not.toHaveBeenCalled();
         expect(sendDiscordDirectMessage).not.toHaveBeenCalled();
      }
   );

   it("skips quietly when no bot token is configured", async () => {
      vi.mocked(getServerEnv).mockReturnValue({} as never);

      expect(await notifyDuelResult({ outcome: "INVITED", duel })).toEqual({
         status: "SKIPPED",
         reason: "NO_BOT_TOKEN",
      });
      expect(sendDiscordDirectMessage).not.toHaveBeenCalled();
      expect(log.warn).not.toHaveBeenCalled();
   });

   it("skips when the recipient has no Discord id", async () => {
      vi.mocked(prisma.user.findMany).mockResolvedValue([
         alice,
         { ...bob, discordId: null },
      ] as never);

      expect(await notifyDuelResult({ outcome: "INVITED", duel })).toEqual({
         status: "SKIPPED",
         reason: "NO_DISCORD_ID",
      });
      expect(sendDiscordDirectMessage).not.toHaveBeenCalled();
   });

   it("skips when a user cannot be found", async () => {
      vi.mocked(prisma.user.findMany).mockResolvedValue([alice] as never);

      expect(await notifyDuelResult({ outcome: "INVITED", duel })).toEqual({
         status: "SKIPPED",
         reason: "USER_NOT_FOUND",
      });
   });

   it("treats a recipient with DMs closed as a quiet skip, not a failure", async () => {
      vi.mocked(sendDiscordDirectMessage).mockResolvedValue({
         status: "SKIPPED",
         reason: "DMS_CLOSED",
      });

      expect(await notifyDuelResult({ outcome: "INVITED", duel })).toEqual({
         status: "SKIPPED",
         reason: "DMS_CLOSED",
      });
      expect(log.info).toHaveBeenCalledTimes(1);
      expect(log.warn).not.toHaveBeenCalled();
   });

   it("warns and returns FAILED when Discord rejects the message", async () => {
      vi.mocked(sendDiscordDirectMessage).mockResolvedValue({
         status: "FAILED",
         error: "Discord API error (500): oops",
      });

      expect(await notifyDuelResult({ outcome: "INVITED", duel })).toEqual({
         status: "FAILED",
         error: "Discord API error (500): oops",
      });
      expect(log.warn).toHaveBeenCalledTimes(1);
   });

   it("never throws, even when the database lookup explodes", async () => {
      vi.mocked(prisma.user.findMany).mockRejectedValue(new Error("db down"));

      expect(await notifyDuelResult({ outcome: "INVITED", duel })).toEqual({
         status: "FAILED",
         error: "db down",
      });
      expect(log.warn).toHaveBeenCalledTimes(1);
   });

   it("keeps names, titles and message text out of the logs", async () => {
      vi.mocked(sendDiscordDirectMessage).mockResolvedValue({
         status: "FAILED",
         error: "Discord API error (500): oops",
      });

      await notifyDuelResult({
         outcome: "INVITED",
         duel: { ...duel, title: "Secret title" },
      });

      const logged = JSON.stringify(log.warn.mock.calls);
      expect(logged).not.toContain("Alice");
      expect(logged).not.toContain("Secret title");
      expect(logged).not.toContain("challenged you");
   });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestDiscord, sendChannelMessage } from "@holdmetoit/discord";
import { sendDiscordDirectMessage } from "./direct-message";

vi.mock("@holdmetoit/discord", () => ({
   requestDiscord: vi.fn(),
   sendChannelMessage: vi.fn(),
   formatDiscordError: (error: unknown) =>
      `formatted: ${error instanceof Error ? error.message : String(error)}`,
}));

const embeds = [{ title: "Hello" }];

describe("sendDiscordDirectMessage", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(requestDiscord).mockResolvedValue({ id: "dm_channel_1" });
      vi.mocked(sendChannelMessage).mockResolvedValue({
         success: true,
         messageId: "m1",
         channelId: "dm_channel_1",
      });
   });

   it("opens a DM channel with the recipient and sends the embeds to it", async () => {
      const result = await sendDiscordDirectMessage({
         recipientDiscordId: "222",
         embeds,
      });

      expect(result).toEqual({ status: "SENT" });
      expect(requestDiscord).toHaveBeenCalledWith("/users/@me/channels", {
         method: "POST",
         body: { recipient_id: "222" },
      });
      expect(sendChannelMessage).toHaveBeenCalledWith({
         channelId: "dm_channel_1",
         embeds,
      });
   });

   it("treats a recipient with DMs closed as a skip, not a failure", async () => {
      vi.mocked(sendChannelMessage).mockResolvedValue({
         success: false,
         error: "Discord API error (403): Cannot send messages to this user",
      });

      expect(
         await sendDiscordDirectMessage({ recipientDiscordId: "222", embeds })
      ).toEqual({ status: "SKIPPED", reason: "DMS_CLOSED" });
   });

   it("reports any other Discord rejection as a failure with its message", async () => {
      vi.mocked(sendChannelMessage).mockResolvedValue({
         success: false,
         error: "Discord API error (500): oops",
      });

      expect(
         await sendDiscordDirectMessage({ recipientDiscordId: "222", embeds })
      ).toEqual({ status: "FAILED", error: "Discord API error (500): oops" });
   });

   it("falls back to a generic message when Discord gives no error text", async () => {
      vi.mocked(sendChannelMessage).mockResolvedValue({ success: false });

      expect(
         await sendDiscordDirectMessage({ recipientDiscordId: "222", embeds })
      ).toEqual({ status: "FAILED", error: "Unknown Discord error" });
   });

   it("never throws: a failure to open the channel becomes a FAILED result", async () => {
      vi.mocked(requestDiscord).mockRejectedValue(new Error("network down"));

      expect(
         await sendDiscordDirectMessage({ recipientDiscordId: "222", embeds })
      ).toEqual({ status: "FAILED", error: "formatted: network down" });
      expect(sendChannelMessage).not.toHaveBeenCalled();
   });

   it("never throws when sending itself rejects", async () => {
      vi.mocked(sendChannelMessage).mockRejectedValue(new Error("boom"));

      expect(
         await sendDiscordDirectMessage({ recipientDiscordId: "222", embeds })
      ).toEqual({ status: "FAILED", error: "formatted: boom" });
   });

   it("skips when opening the channel is refused for closed DMs", async () => {
      vi.mocked(requestDiscord).mockRejectedValue(
         new Error("Cannot send messages to this user")
      );

      expect(
         await sendDiscordDirectMessage({ recipientDiscordId: "222", embeds })
      ).toEqual({ status: "SKIPPED", reason: "DMS_CLOSED" });
   });
});

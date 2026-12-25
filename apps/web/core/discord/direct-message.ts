import {
   formatDiscordError,
   requestDiscord,
   sendChannelMessage,
   type DiscordEmbed,
} from "@holdmetoit/discord";

/** Discord's message for a recipient who has DMs closed (error 50007). */
const DMS_CLOSED_PATTERN = /cannot send messages to this user/i;

export type DirectMessageResult =
   | { status: "SENT" }
   /** The recipient does not accept DMs from this bot: expected, not an error. */
   | { status: "SKIPPED"; reason: "DMS_CLOSED" }
   | { status: "FAILED"; error: string };

/**
 * Sends a Discord DM to a user by their Discord id.
 *
 * Never throws: every failure comes back as a result so a notification can
 * never break the action that triggered it. Opening the DM channel is
 * idempotent (Discord returns the existing one).
 */
export async function sendDiscordDirectMessage(params: {
   recipientDiscordId: string;
   embeds: DiscordEmbed[];
}): Promise<DirectMessageResult> {
   try {
      const channel = await requestDiscord<{ id: string }>(
         "/users/@me/channels",
         {
            method: "POST",
            body: { recipient_id: params.recipientDiscordId },
         }
      );
      const sent = await sendChannelMessage({
         channelId: channel.id,
         embeds: params.embeds,
      });

      if (sent.success) return { status: "SENT" };

      return toFailure(sent.error ?? "Unknown Discord error");
   } catch (error) {
      // Opening the channel throws, and can reject a closed-DM recipient too.
      return toFailure(formatDiscordError(error));
   }
}

function toFailure(error: string): DirectMessageResult {
   return DMS_CLOSED_PATTERN.test(error)
      ? { status: "SKIPPED", reason: "DMS_CLOSED" }
      : { status: "FAILED", error };
}

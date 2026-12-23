import { prisma } from "@/core/db";
import { getServerEnv } from "@/core/env/server";
import { createLogger, logEvents } from "@/core/observability/logger";
import {
   formatDiscordError,
   requestDiscord,
   sendChannelMessage,
} from "@holdmetoit/discord";
import {
   buildFriendshipNotificationMessage,
   getFriendshipNotificationIntent,
   type FriendshipNotificationKind,
} from "../domain/friendship-notifications";
import type { FriendshipDecision } from "../domain/friendship.types";

const logger = createLogger("friends");

export type FriendshipNotificationSkipReason =
   | "NOT_APPLICABLE"
   | "NO_BOT_TOKEN"
   | "USER_NOT_FOUND"
   | "NO_DISCORD_ID"
   | "DMS_CLOSED";

export type FriendshipNotificationResult =
   | { status: "SENT"; kind: FriendshipNotificationKind }
   | { status: "SKIPPED"; reason: FriendshipNotificationSkipReason }
   | { status: "FAILED"; error: string };

/** Discord's message for a recipient who has DMs closed (error 50007). */
const DMS_CLOSED_PATTERN = /cannot send messages to this user/i;

/**
 * Send the Discord DM (if any) that an ALLOWED friendship decision calls for.
 *
 * Fail-soft by design: this NEVER throws, and a failed or skipped DM must not
 * affect the friend action that triggered it. Expected, benign cases (no bot
 * token in local dev, user without a Discord id, recipient has DMs closed) are
 * logged quietly; real failures are warned.
 */
export async function notifyFriendshipDecision(
   decision: FriendshipDecision
): Promise<FriendshipNotificationResult> {
   const intent = getFriendshipNotificationIntent(decision);
   if (!intent) {
      return { status: "SKIPPED", reason: "NOT_APPLICABLE" };
   }

   const context = {
      kind: intent.kind,
      recipientId: intent.recipientId,
      actorId: intent.actorId,
   };

   const skip = (
      reason: FriendshipNotificationSkipReason,
      level: "debug" | "info" = "debug"
   ): FriendshipNotificationResult => {
      logger[level](logEvents.friendNotificationSkipped, {
         context: { ...context, reason },
      });
      return { status: "SKIPPED", reason };
   };

   try {
      const env = getServerEnv();
      if (!env.DISCORD_BOT_TOKEN) return skip("NO_BOT_TOKEN");

      const users = await prisma.user.findMany({
         where: { id: { in: [intent.recipientId, intent.actorId] } },
         select: {
            id: true,
            discordId: true,
            username: true,
            displayName: true,
         },
      });
      const recipient = users.find((user) => user.id === intent.recipientId);
      const actor = users.find((user) => user.id === intent.actorId);
      if (!recipient || !actor) return skip("USER_NOT_FOUND");
      if (!recipient.discordId) return skip("NO_DISCORD_ID");

      const message = buildFriendshipNotificationMessage({
         kind: intent.kind,
         actor,
         appUrl: env.AUTH_URL,
      });

      // Opening a DM channel is idempotent: Discord returns the existing one.
      const channel = await requestDiscord<{ id: string }>(
         "/users/@me/channels",
         {
            method: "POST",
            body: { recipient_id: recipient.discordId },
         }
      );
      const sent = await sendChannelMessage({
         channelId: channel.id,
         embeds: message.embeds,
      });

      if (sent.success) {
         return { status: "SENT", kind: intent.kind };
      }

      const error = sent.error ?? "Unknown Discord error";
      if (DMS_CLOSED_PATTERN.test(error)) return skip("DMS_CLOSED", "info");

      logger.warn(logEvents.friendNotificationFailed, {
         context: { ...context, error },
      });
      return { status: "FAILED", error };
   } catch (error) {
      const message = formatDiscordError(error);
      logger.warn(logEvents.friendNotificationFailed, {
         context: { ...context, error: message },
      });
      return { status: "FAILED", error: message };
   }
}

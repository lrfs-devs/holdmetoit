import { prisma } from "@/core/db";
import { sendDiscordDirectMessage } from "@/core/discord/direct-message";
import { getServerEnv } from "@/core/env/server";
import { createLogger, logEvents } from "@/core/observability/logger";
import type { DuelInviteOutcome } from "../domain/duel-invite";
import {
   buildDuelNotificationMessage,
   getDuelNotificationIntent,
   type DuelNotificationKind,
} from "../domain/duel-notifications";
import type { DuelSummary } from "../domain/duel.types";

const logger = createLogger("duels");

export type DuelNotificationSkipReason =
   | "NOT_APPLICABLE"
   | "NO_BOT_TOKEN"
   | "USER_NOT_FOUND"
   | "NO_DISCORD_ID"
   | "DMS_CLOSED";

export type DuelNotificationResult =
   | { status: "SENT"; kind: DuelNotificationKind }
   | { status: "SKIPPED"; reason: DuelNotificationSkipReason }
   | { status: "FAILED"; error: string };

/**
 * Send the Discord DM (if any) that a successful duel action calls for.
 *
 * Fail-soft by design: this NEVER throws, and a failed or skipped DM must not
 * affect the duel action that triggered it. Expected, benign cases (no bot
 * token in local dev, a user without a Discord id, recipient has DMs closed)
 * are logged quietly; real failures are warned. Logs carry ids only, never
 * names or message text.
 */
export async function notifyDuelResult(result: {
   outcome: DuelInviteOutcome;
   duel: DuelSummary;
}): Promise<DuelNotificationResult> {
   const intent = getDuelNotificationIntent(result);
   if (!intent) return { status: "SKIPPED", reason: "NOT_APPLICABLE" };

   const context = {
      kind: intent.kind,
      duelId: result.duel.id,
      recipientId: intent.recipientId,
      actorId: intent.actorId,
   };

   const skip = (
      reason: DuelNotificationSkipReason,
      level: "debug" | "info" = "debug"
   ): DuelNotificationResult => {
      logger[level](logEvents.duelNotificationSkipped, {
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

      const message = buildDuelNotificationMessage({
         kind: intent.kind,
         actor,
         duel: result.duel,
         appUrl: env.AUTH_URL,
      });

      const sent = await sendDiscordDirectMessage({
         recipientDiscordId: recipient.discordId,
         embeds: message.embeds,
      });

      if (sent.status === "SENT") return { status: "SENT", kind: intent.kind };
      if (sent.status === "SKIPPED") return skip("DMS_CLOSED", "info");

      logger.warn(logEvents.duelNotificationFailed, {
         context: { ...context, error: sent.error },
      });
      return { status: "FAILED", error: sent.error };
   } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn(logEvents.duelNotificationFailed, {
         context: { ...context, error: message },
      });
      return { status: "FAILED", error: message };
   }
}

import type { DiscordEmbed } from "@holdmetoit/discord";
import {
   sanitizeNotificationName,
   type NotificationUser,
} from "@/features/friends/domain/friendship-notifications";
import { formatSecondsToHuman } from "@/features/study-logs/domain/duration";
import type { DuelInviteOutcome } from "./duel-invite";
import type { DuelSummary } from "./duel.types";

/**
 * Pure rules for duel notifications (#159). Zero framework imports (Law L7);
 * delivery lives in the data layer.
 */

/** Where invites are answered in the web app. */
export const DUELS_PATH = "/duels";

export type DuelNotificationKind = "INVITE_RECEIVED" | "INVITE_ACCEPTED";

export interface DuelNotificationIntent {
   kind: DuelNotificationKind;
   /** Who should be told. */
   recipientId: string;
   /** Who the notification is about (shown by name in the message). */
   actorId: string;
}

const COLOR_INVITE = 0x5865f2;
const COLOR_ACCEPTED = 0x57f287;

/**
 * Decide who (if anyone) to notify about an ALLOWED duel action.
 *
 * - An invite was sent: tell the person who was challenged.
 * - An invite was accepted: tell the person who challenged.
 *
 * Declines and cancellations are deliberately silent: telling someone they
 * were turned down invites conflict, and a cancelled invite needs no reply.
 */
export function getDuelNotificationIntent(result: {
   outcome: DuelInviteOutcome;
   duel: Pick<DuelSummary, "challengerId" | "opponentId">;
}): DuelNotificationIntent | null {
   const { challengerId, opponentId } = result.duel;
   if (!challengerId || !opponentId || challengerId === opponentId) return null;

   switch (result.outcome) {
      case "INVITED":
         return {
            kind: "INVITE_RECEIVED",
            recipientId: opponentId,
            actorId: challengerId,
         };
      case "ACCEPTED":
         return {
            kind: "INVITE_ACCEPTED",
            recipientId: challengerId,
            actorId: opponentId,
         };
      default:
         return null;
   }
}

function resolveBaseUrl(appUrl: string | null | undefined): string | null {
   const trimmed = appUrl?.trim().replace(/\/+$/, "");
   return trimmed && /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function formatUtcDate(date: Date): string {
   return `${date.toISOString().slice(0, 10)} (UTC)`;
}

function dayLabel(days: number): string {
   return `${days}-day`;
}

export interface BuildDuelNotificationInput {
   kind: DuelNotificationKind;
   actor: NotificationUser;
   duel: Pick<
      DuelSummary,
      "durationDays" | "targetSeconds" | "title" | "startAt" | "challengeId"
   >;
   appUrl?: string | null;
}

/** Builds the Discord embed sent to the recipient. */
export function buildDuelNotificationMessage({
   kind,
   actor,
   duel,
   appUrl,
}: BuildDuelNotificationInput): { embeds: DiscordEmbed[] } {
   const name = sanitizeNotificationName(
      actor.displayName?.trim() || actor.username
   );
   const baseUrl = resolveBaseUrl(appUrl);
   const target = formatSecondsToHuman(duel.targetSeconds);
   const named = duel.title
      ? ` called "${sanitizeNotificationName(duel.title)}"`
      : "";

   const embed: DiscordEmbed =
      kind === "INVITE_RECEIVED"
         ? {
              title: "New duel invite",
              description: `**${name}** challenged you to a ${dayLabel(duel.durationDays)} study duel${named}: first to out-study the other, with a ${target} target each. Accept or decline from your duels page.`,
              color: COLOR_INVITE,
           }
         : {
              title: "Duel accepted",
              description: `**${name}** accepted your ${dayLabel(duel.durationDays)} duel${named}.${
                 duel.startAt
                    ? ` It starts ${formatUtcDate(duel.startAt)}.`
                    : ""
              } Target: ${target} each.`,
              color: COLOR_ACCEPTED,
           };

   if (baseUrl) {
      embed.url =
         kind === "INVITE_ACCEPTED" && duel.challengeId
            ? `${baseUrl}/challenge/${duel.challengeId}`
            : `${baseUrl}${DUELS_PATH}`;
   }
   embed.footer = { text: "HoldMeToIt" };

   return { embeds: [embed] };
}

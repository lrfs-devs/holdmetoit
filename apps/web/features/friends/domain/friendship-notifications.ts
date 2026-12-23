import type { DiscordEmbed } from "@holdmetoit/discord";
import { buildUserProfileUrl } from "@/features/participant-stats/domain/profile-url";
import type { FriendshipDecision } from "./friendship.types";

/**
 * Pure rules for friend-request notifications (#145).
 * Zero framework / ORM imports (Law L7); delivery lives in the data layer.
 */

export type FriendshipNotificationKind =
   "REQUEST_RECEIVED" | "REQUEST_ACCEPTED";

export interface FriendshipNotificationIntent {
   kind: FriendshipNotificationKind;
   /** Who should be told. */
   recipientId: string;
   /** Who the notification is about (shown by name in the message). */
   actorId: string;
}

/** Where the request inbox lives in the web app. */
export const FRIEND_REQUESTS_PATH = "/friends";

const MAX_NAME_LENGTH = 64;
const ZERO_WIDTH_SPACE = "\u200b";
const FALLBACK_NAME = "Someone";

const COLOR_REQUEST = 0x5865f2;
const COLOR_ACCEPTED = 0x57f287;

/**
 * Decide who (if anyone) to notify about an ALLOWED friendship decision.
 *
 * - A request was sent (or re-sent): tell the person who received it.
 * - A request was accepted (directly, or automatically because both people
 *   asked): tell the person who originally asked.
 *
 * Everything else is deliberately silent. In particular declines, cancels,
 * unfriends and blocks never notify anyone: telling a person they were
 * declined or blocked invites conflict and would reveal a block.
 */
export function getFriendshipNotificationIntent(
   decision: FriendshipDecision
): FriendshipNotificationIntent | null {
   if (!decision.ok) return null;

   const { outcome, mutation } = decision;
   if (mutation.type !== "CREATE" && mutation.type !== "UPDATE") return null;

   let intent: FriendshipNotificationIntent;
   switch (outcome) {
      case "REQUEST_SENT":
      case "REQUEST_RESENT":
         // senderId is the requester, receiverId is who must respond.
         intent = {
            kind: "REQUEST_RECEIVED",
            recipientId: mutation.receiverId,
            actorId: mutation.senderId,
         };
         break;

      case "ACCEPTED":
      case "AUTO_ACCEPTED":
         // The row keeps the ORIGINAL requester as sender; the person who just
         // accepted is the receiver.
         intent = {
            kind: "REQUEST_ACCEPTED",
            recipientId: mutation.senderId,
            actorId: mutation.receiverId,
         };
         break;

      default:
         return null;
   }

   if (!intent.recipientId || !intent.actorId) return null;
   if (intent.recipientId === intent.actorId) return null;
   return intent;
}

export interface NotificationUser {
   id?: string | null;
   username?: string | null;
   displayName?: string | null;
}

/**
 * Makes a user-chosen name safe to embed in a Discord message: single line,
 * length-capped, with markdown, mentions and auto-linking neutralised.
 */
export function sanitizeNotificationName(
   raw: string | null | undefined
): string {
   const cleaned = Array.from(
      (raw ?? "")
         // eslint-disable-next-line no-control-regex
         .replace(
            /[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\u202a-\u202e]+/g,
            " "
         )
         .replace(/\s+/g, " ")
         .trim()
   )
      .slice(0, MAX_NAME_LENGTH)
      .join("")
      .trim();

   if (!cleaned) return FALLBACK_NAME;

   return cleaned
      .replace(/([\\*_~`|>\[\]()#])/g, "\\$1")
      .replace(/@/g, `@${ZERO_WIDTH_SPACE}`)
      .replace(/</g, `<${ZERO_WIDTH_SPACE}`)
      .replace(/:\/\//g, `:${ZERO_WIDTH_SPACE}//`);
}

function resolveBaseUrl(appUrl: string | null | undefined): string | null {
   const trimmed = appUrl?.trim().replace(/\/+$/, "");
   return trimmed && /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

export interface BuildFriendshipNotificationInput {
   kind: FriendshipNotificationKind;
   actor: NotificationUser;
   appUrl?: string | null;
}

/** Builds the Discord embed sent to the recipient. */
export function buildFriendshipNotificationMessage({
   kind,
   actor,
   appUrl,
}: BuildFriendshipNotificationInput): { embeds: DiscordEmbed[] } {
   const name = sanitizeNotificationName(
      actor.displayName?.trim() || actor.username
   );
   const baseUrl = resolveBaseUrl(appUrl);

   const embed: DiscordEmbed =
      kind === "REQUEST_RECEIVED"
         ? {
              title: "New friend request",
              description: `**${name}** wants to be your friend on HoldMeToIt. Open your friend requests to accept or decline.`,
              color: COLOR_REQUEST,
           }
         : {
              title: "Friend request accepted",
              description: `**${name}** accepted your friend request. You're now friends on HoldMeToIt.`,
              color: COLOR_ACCEPTED,
           };

   if (baseUrl) {
      embed.url =
         kind === "REQUEST_RECEIVED"
            ? `${baseUrl}${FRIEND_REQUESTS_PATH}`
            : `${baseUrl}${buildUserProfileUrl(actor)}`;
   }
   embed.footer = { text: "HoldMeToIt" };

   return { embeds: [embed] };
}

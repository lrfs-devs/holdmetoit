import type { FriendshipDenialReason } from "./friendship.types";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface FriendshipDenialMessage {
   /** Stable machine code for client branching (equals the denial reason). */
   code: FriendshipDenialReason;
   /** Safe, user-facing text. Never reveals that someone blocked the viewer. */
   message: string;
}

/** Whole days left, rounded up, never less than 1. */
function daysUntil(availableAt: Date, now: Date): number {
   return Math.max(
      1,
      Math.ceil((availableAt.getTime() - now.getTime()) / DAY_MS)
   );
}

/** Turns a domain denial into the code + message a client may display. */
export function describeFriendshipDenial(
   reason: FriendshipDenialReason,
   options: { availableAt?: Date; now?: Date } = {}
): FriendshipDenialMessage {
   switch (reason) {
      case "INVALID_USER":
         return { code: reason, message: "That user is not valid." };
      case "SELF_ACTION":
         return { code: reason, message: "You can't do that to yourself." };
      case "NOT_FOUND":
         return {
            code: reason,
            message: "That friend request no longer exists.",
         };
      case "INVALID_STATE":
         return {
            code: reason,
            message: "That friend request has already been handled.",
         };
      case "NOT_RECEIVER":
         return {
            code: reason,
            message:
               "Only the person who received a request can respond to it.",
         };
      case "NOT_SENDER":
         return {
            code: reason,
            message: "Only the person who sent a request can cancel it.",
         };
      case "NOT_PARTICIPANT":
         return {
            code: reason,
            message: "You can only remove your own friends.",
         };
      case "ALREADY_PENDING":
         return {
            code: reason,
            message: "You've already sent this person a friend request.",
         };
      case "ALREADY_FRIENDS":
         return { code: reason, message: "You're already friends." };
      case "ALREADY_BLOCKED":
         return { code: reason, message: "You've already blocked this user." };
      case "BLOCKED_BY_YOU":
         return {
            code: reason,
            message:
               "You've blocked this user. Unblock them to send a friend request.",
         };
      case "REQUEST_UNAVAILABLE":
         return {
            code: reason,
            message: "Unable to send a friend request to this user.",
         };
      case "COOLDOWN_ACTIVE": {
         if (options.availableAt && options.now) {
            const days = daysUntil(options.availableAt, options.now);
            return {
               code: reason,
               message: `You can send this person another request in ${days} ${days === 1 ? "day" : "days"}.`,
            };
         }
         return {
            code: reason,
            message:
               "You need to wait before sending this person another request.",
         };
      }
      case "TOO_MANY_PENDING":
         return {
            code: reason,
            message:
               "You have too many pending friend requests. Cancel some or wait for replies first.",
         };
      case "NOT_BLOCKED":
         return { code: reason, message: "This user isn't blocked." };
      default: {
         const unreachable: never = reason;
         return unreachable;
      }
   }
}

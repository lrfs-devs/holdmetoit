import type { DuelDenialReason } from "./duel-invite";

const HOUR_MS = 60 * 60 * 1000;

export interface DuelDenialMessage {
   /** Stable machine code for client branching (equals the denial reason). */
   code: DuelDenialReason;
   /** Safe, user-facing text. */
   message: string;
}

/** Whole hours left, rounded up, never less than 1. */
function hoursUntil(availableAt: Date, now: Date): number {
   return Math.max(
      1,
      Math.ceil((availableAt.getTime() - now.getTime()) / HOUR_MS)
   );
}

/** Turns a domain denial into the code + message a client may display. */
export function describeDuelDenial(
   reason: DuelDenialReason,
   options: { availableAt?: Date; now?: Date } = {}
): DuelDenialMessage {
   switch (reason) {
      case "INVALID_USER":
         return { code: reason, message: "That user is not valid." };
      case "SELF_DUEL":
         return { code: reason, message: "You can't challenge yourself." };
      case "NOT_FRIENDS":
         return {
            code: reason,
            message: "You can only challenge your friends.",
         };
      case "INVITE_ALREADY_PENDING":
         return {
            code: reason,
            message: "There is already an open duel invite between you two.",
         };
      case "TOO_MANY_PENDING":
         return {
            code: reason,
            message:
               "You have too many unanswered duel invites. Cancel some or wait for replies first.",
         };
      case "COOLDOWN_ACTIVE": {
         if (options.availableAt && options.now) {
            const hours = hoursUntil(options.availableAt, options.now);
            return {
               code: reason,
               message: `Your last invite to them was closed recently. You can invite them again in ${hours} ${hours === 1 ? "hour" : "hours"}.`,
            };
         }
         return {
            code: reason,
            message:
               "Your last invite to them was closed recently. Please wait before inviting them again.",
         };
      }
      case "NOT_FOUND":
         return { code: reason, message: "That duel invite no longer exists." };
      case "NOT_OPPONENT":
         return {
            code: reason,
            message:
               "Only the person who was challenged can respond to this invite.",
         };
      case "NOT_CHALLENGER":
         return {
            code: reason,
            message: "Only the person who sent this invite can cancel it.",
         };
      case "INVALID_STATE":
         return {
            code: reason,
            message: "That duel invite has already been answered.",
         };
      case "EXPIRED":
         return { code: reason, message: "That duel invite has expired." };
      case "PARTICIPANT_BUSY":
         return {
            code: reason,
            message:
               "You or your opponent already have a challenge running during this duel's dates, so it can't start.",
         };
      default: {
         const unreachable: never = reason;
         return unreachable;
      }
   }
}

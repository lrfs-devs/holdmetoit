/**
 * Pure domain types for the friend request system (#145).
 * Zero framework / ORM imports (Law L7). Prisma's `FriendshipStatus` enum is
 * structurally identical to this union, so repository rows are assignable.
 */
export const FRIENDSHIP_STATUSES = [
   "PENDING",
   "ACCEPTED",
   "DECLINED",
   "BLOCKED",
] as const;

export type FriendshipStatus = (typeof FRIENDSHIP_STATUSES)[number];

/**
 * The single row stored for a user pair.
 *
 * Direction is meaningful:
 * - PENDING / DECLINED: `senderId` is the requester.
 * - ACCEPTED: direction is irrelevant (it records who asked first).
 * - BLOCKED: `senderId` is the first blocker. When `reciprocalBlock` is true
 *   `receiverId` has blocked `senderId` too, so each user's block is stored
 *   (and removed) independently inside the one row.
 *
 * `declinedAt` + `declinedRequesterId` hold the decline cooldown. They survive
 * a block or unblock so the wait cannot be skipped that way; the requester is
 * stored separately because a block rewrites `senderId`.
 */
export interface FriendshipRecord {
   senderId: string;
   receiverId: string;
   status: FriendshipStatus;
   declinedAt: Date | null;
   /** BLOCKED only: `receiverId` also blocks `senderId`. Absent means false. */
   reciprocalBlock?: boolean;
   /** Who the decline cooldown binds. Absent means `senderId`. */
   declinedRequesterId?: string | null;
}

/** What the data layer should do to the pair's row. */
export type FriendshipMutation =
   | {
        type: "CREATE";
        senderId: string;
        receiverId: string;
        status: FriendshipStatus;
     }
   | {
        type: "UPDATE";
        senderId: string;
        receiverId: string;
        status: FriendshipStatus;
        declinedAt: Date | null;
        reciprocalBlock: boolean;
        declinedRequesterId: string | null;
     }
   | { type: "DELETE" }
   | { type: "NOOP" };

/** Human-meaningful result of an allowed action, for UI messaging. */
export type FriendshipOutcome =
   | "REQUEST_SENT"
   | "REQUEST_RESENT"
   | "AUTO_ACCEPTED"
   | "ACCEPTED"
   | "DECLINED"
   | "CANCELLED"
   | "UNFRIENDED"
   | "BLOCKED"
   | "UNBLOCKED"
   | "NO_CHANGE";

export type FriendshipDenialReason =
   | "INVALID_USER"
   | "SELF_ACTION"
   | "NOT_FOUND"
   | "INVALID_STATE"
   | "NOT_RECEIVER"
   | "NOT_SENDER"
   | "NOT_PARTICIPANT"
   | "ALREADY_PENDING"
   | "ALREADY_FRIENDS"
   | "ALREADY_BLOCKED"
   | "BLOCKED_BY_YOU"
   | "REQUEST_UNAVAILABLE"
   | "COOLDOWN_ACTIVE"
   | "TOO_MANY_PENDING"
   | "NOT_BLOCKED";

export type FriendshipDecision =
   | {
        ok: true;
        outcome: FriendshipOutcome;
        mutation: FriendshipMutation;
     }
   | {
        ok: false;
        reason: FriendshipDenialReason;
        /** Only set for COOLDOWN_ACTIVE: when the requester may try again. */
        availableAt?: Date;
     };

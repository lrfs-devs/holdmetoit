import type {
   FriendshipDecision,
   FriendshipDenialReason,
   FriendshipMutation,
   FriendshipOutcome,
   FriendshipRecord,
} from "./friendship.types";

/** Days a declined requester must wait before asking the same person again. */
export const FRIEND_REQUEST_COOLDOWN_DAYS = 7;

/**
 * Most unanswered requests one user may have outstanding at once. Bounds
 * "request everyone" spam (and the DMs it would trigger) without any
 * rate-limiting infrastructure.
 */
export const MAX_PENDING_OUTGOING_REQUESTS = 25;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * All `existing` parameters are the single row between the two users in
 * EITHER direction (or null), as returned by the repository's pair lookup.
 * Functions return a decision; they never touch the database.
 */

function allow(
   outcome: FriendshipOutcome,
   mutation: FriendshipMutation
): FriendshipDecision {
   return { ok: true, outcome, mutation };
}

function deny(
   reason: FriendshipDenialReason,
   availableAt?: Date
): FriendshipDecision {
   return availableAt
      ? { ok: false, reason, availableAt }
      : { ok: false, reason };
}

function isBlank(value: string | null | undefined): boolean {
   return !value || value.trim().length === 0;
}

/** When a decline made at `declinedAt` stops blocking re-requests. */
export function getCooldownEndsAt(
   declinedAt: Date,
   cooldownDays: number = FRIEND_REQUEST_COOLDOWN_DAYS
): Date {
   return new Date(declinedAt.getTime() + cooldownDays * DAY_MS);
}

/** True when the record is an accepted (mutual) friendship. */
export function isAcceptedFriendship(
   record: FriendshipRecord | null | undefined
): boolean {
   return record?.status === "ACCEPTED";
}

/**
 * `requesterId` asks `targetId` to be friends.
 *
 * - No row: create PENDING.
 * - Opposite pending request exists: auto-accept (both want it).
 * - DECLINED: reuse the row and reset to PENDING. The 7-day cooldown only
 *   applies to the person who was declined; the decliner may ask any time.
 * - A requester already at MAX_PENDING_OUTGOING_REQUESTS cannot open another
 *   pending request (auto-accepting someone who asked first is still fine).
 * - BLOCKED: always rejected. The blocked person gets a neutral reason so the
 *   block is not revealed; the blocker is told to unblock first.
 */
export function decideSendRequest({
   requesterId,
   targetId,
   existing,
   now,
   pendingOutgoingCount = 0,
}: {
   requesterId: string;
   targetId: string;
   existing: FriendshipRecord | null;
   now: Date;
   /** How many PENDING requests the requester already has outstanding. */
   pendingOutgoingCount?: number;
}): FriendshipDecision {
   const atPendingLimit = pendingOutgoingCount >= MAX_PENDING_OUTGOING_REQUESTS;

   if (isBlank(requesterId) || isBlank(targetId)) {
      return deny("INVALID_USER");
   }
   if (requesterId === targetId) {
      return deny("SELF_ACTION");
   }

   if (!existing) {
      if (atPendingLimit) return deny("TOO_MANY_PENDING");
      return allow("REQUEST_SENT", {
         type: "CREATE",
         senderId: requesterId,
         receiverId: targetId,
         status: "PENDING",
      });
   }

   switch (existing.status) {
      case "BLOCKED":
         return existing.senderId === requesterId
            ? deny("BLOCKED_BY_YOU")
            : deny("REQUEST_UNAVAILABLE");

      case "ACCEPTED":
         return deny("ALREADY_FRIENDS");

      case "PENDING":
         if (existing.senderId === requesterId) {
            return deny("ALREADY_PENDING");
         }
         return allow("AUTO_ACCEPTED", {
            type: "UPDATE",
            senderId: existing.senderId,
            receiverId: existing.receiverId,
            status: "ACCEPTED",
            declinedAt: null,
         });

      case "DECLINED": {
         const isDeclinedParty = existing.senderId === requesterId;
         if (isDeclinedParty && existing.declinedAt) {
            const availableAt = getCooldownEndsAt(existing.declinedAt);
            if (now.getTime() < availableAt.getTime()) {
               return deny("COOLDOWN_ACTIVE", availableAt);
            }
         }
         if (atPendingLimit) return deny("TOO_MANY_PENDING");
         return allow("REQUEST_RESENT", {
            type: "UPDATE",
            senderId: requesterId,
            receiverId: targetId,
            status: "PENDING",
            declinedAt: null,
         });
      }

      default: {
         const unreachable: never = existing.status;
         return unreachable;
      }
   }
}

/**
 * Guards shared by accept / decline / cancel: the row must be a live request.
 * BLOCKED rows report NOT_FOUND so a block is never revealed through these.
 */
function requirePendingRequest(
   existing: FriendshipRecord | null
): FriendshipDecision | null {
   if (!existing || existing.status === "BLOCKED") {
      return deny("NOT_FOUND");
   }
   if (existing.status !== "PENDING") {
      return deny("INVALID_STATE");
   }
   return null;
}

/** The receiver accepts a pending request. */
export function decideAcceptRequest({
   actorId,
   existing,
}: {
   actorId: string;
   existing: FriendshipRecord | null;
}): FriendshipDecision {
   if (isBlank(actorId)) return deny("INVALID_USER");
   const guard = requirePendingRequest(existing);
   if (guard) return guard;
   const record = existing as FriendshipRecord;
   if (record.receiverId !== actorId) return deny("NOT_RECEIVER");

   return allow("ACCEPTED", {
      type: "UPDATE",
      senderId: record.senderId,
      receiverId: record.receiverId,
      status: "ACCEPTED",
      declinedAt: null,
   });
}

/** The receiver declines a pending request; starts the re-request cooldown. */
export function decideDeclineRequest({
   actorId,
   existing,
   now,
}: {
   actorId: string;
   existing: FriendshipRecord | null;
   now: Date;
}): FriendshipDecision {
   if (isBlank(actorId)) return deny("INVALID_USER");
   const guard = requirePendingRequest(existing);
   if (guard) return guard;
   const record = existing as FriendshipRecord;
   if (record.receiverId !== actorId) return deny("NOT_RECEIVER");

   return allow("DECLINED", {
      type: "UPDATE",
      senderId: record.senderId,
      receiverId: record.receiverId,
      status: "DECLINED",
      declinedAt: now,
   });
}

/** The sender withdraws their own pending request (row is removed). */
export function decideCancelRequest({
   actorId,
   existing,
}: {
   actorId: string;
   existing: FriendshipRecord | null;
}): FriendshipDecision {
   if (isBlank(actorId)) return deny("INVALID_USER");
   const guard = requirePendingRequest(existing);
   if (guard) return guard;
   const record = existing as FriendshipRecord;
   if (record.senderId !== actorId) return deny("NOT_SENDER");

   return allow("CANCELLED", { type: "DELETE" });
}

/** Either friend removes the friendship (row is removed, no cooldown). */
export function decideUnfriend({
   actorId,
   existing,
}: {
   actorId: string;
   existing: FriendshipRecord | null;
}): FriendshipDecision {
   if (isBlank(actorId)) return deny("INVALID_USER");
   if (!existing || existing.status === "BLOCKED") {
      return deny("NOT_FOUND");
   }
   if (existing.status !== "ACCEPTED") {
      return deny("INVALID_STATE");
   }
   if (existing.senderId !== actorId && existing.receiverId !== actorId) {
      return deny("NOT_PARTICIPANT");
   }

   return allow("UNFRIENDED", { type: "DELETE" });
}

/**
 * `actorId` blocks `targetId`. Works from any prior state and ends any
 * friendship or pending request. The row is rewritten so `actorId` is the
 * sender (blocker).
 *
 * One row cannot hold two blocks. If the target already blocked the actor the
 * two already cannot interact, so this is a silent no-op (it must not reveal
 * the existing block).
 */
export function decideBlock({
   actorId,
   targetId,
   existing,
}: {
   actorId: string;
   targetId: string;
   existing: FriendshipRecord | null;
}): FriendshipDecision {
   if (isBlank(actorId) || isBlank(targetId)) {
      return deny("INVALID_USER");
   }
   if (actorId === targetId) {
      return deny("SELF_ACTION");
   }

   if (!existing) {
      return allow("BLOCKED", {
         type: "CREATE",
         senderId: actorId,
         receiverId: targetId,
         status: "BLOCKED",
      });
   }

   if (existing.status === "BLOCKED") {
      return existing.senderId === actorId
         ? deny("ALREADY_BLOCKED")
         : allow("NO_CHANGE", { type: "NOOP" });
   }

   return allow("BLOCKED", {
      type: "UPDATE",
      senderId: actorId,
      receiverId: targetId,
      status: "BLOCKED",
      declinedAt: null,
   });
}

/**
 * Only the blocker can unblock (row is removed; the pair starts fresh).
 * Anyone else gets NOT_BLOCKED so the block is never revealed.
 */
export function decideUnblock({
   actorId,
   existing,
}: {
   actorId: string;
   existing: FriendshipRecord | null;
}): FriendshipDecision {
   if (isBlank(actorId)) return deny("INVALID_USER");
   if (
      !existing ||
      existing.status !== "BLOCKED" ||
      existing.senderId !== actorId
   ) {
      return deny("NOT_BLOCKED");
   }

   return allow("UNBLOCKED", { type: "DELETE" });
}

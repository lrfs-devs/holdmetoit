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

type UpdateMutation = Extract<FriendshipMutation, { type: "UPDATE" }>;

/**
 * Builds an UPDATE that starts from the existing row, so any field a decision
 * does not mention (decline deadline, reciprocal block) is carried over
 * instead of silently reset.
 */
function updateFrom(
   existing: FriendshipRecord,
   changes: Partial<Omit<UpdateMutation, "type">>
): UpdateMutation {
   return {
      type: "UPDATE",
      senderId: existing.senderId,
      receiverId: existing.receiverId,
      status: existing.status,
      declinedAt: existing.declinedAt,
      reciprocalBlock: existing.reciprocalBlock ?? false,
      declinedRequesterId: getDeclinedRequesterId(existing),
      ...changes,
   };
}

/** Who a stored decline cooldown binds (the person whose request was declined). */
export function getDeclinedRequesterId(
   record: FriendshipRecord
): string | null {
   if (!record.declinedAt) return null;
   return record.declinedRequesterId ?? record.senderId;
}

/** True when `userId` holds a block on this BLOCKED row (either side can). */
export function isBlockedBy(record: FriendshipRecord, userId: string): boolean {
   if (record.status !== "BLOCKED") return false;
   return (
      record.senderId === userId ||
      (record.receiverId === userId && record.reciprocalBlock === true)
   );
}

/** The end of the cooldown `userId` is still bound by on this row, if any. */
export function getActiveCooldownEndsAt(
   record: FriendshipRecord,
   userId: string,
   now: Date
): Date | null {
   if (!record.declinedAt) return null;
   if (getDeclinedRequesterId(record) !== userId) return null;
   const availableAt = getCooldownEndsAt(record.declinedAt);
   return now.getTime() < availableAt.getTime() ? availableAt : null;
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
 * - DECLINED: the 7-day cooldown binds the declined requester only, even if a
 *   block and unblock happened since (see `FriendshipRecord`).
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
         return isBlockedBy(existing, requesterId)
            ? deny("BLOCKED_BY_YOU")
            : deny("REQUEST_UNAVAILABLE");

      case "ACCEPTED":
         return deny("ALREADY_FRIENDS");

      case "PENDING":
         if (existing.senderId === requesterId) {
            return deny("ALREADY_PENDING");
         }
         return allow(
            "AUTO_ACCEPTED",
            updateFrom(existing, {
               status: "ACCEPTED",
               declinedAt: null,
               declinedRequesterId: null,
            })
         );

      case "DECLINED": {
         const cooldownEndsAt = getActiveCooldownEndsAt(
            existing,
            requesterId,
            now
         );
         if (cooldownEndsAt) return deny("COOLDOWN_ACTIVE", cooldownEndsAt);
         if (atPendingLimit) return deny("TOO_MANY_PENDING");
         return allow(
            "REQUEST_RESENT",
            updateFrom(existing, {
               senderId: requesterId,
               receiverId: targetId,
               status: "PENDING",
               declinedAt: null,
               declinedRequesterId: null,
            })
         );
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

   return allow(
      "ACCEPTED",
      updateFrom(record, {
         status: "ACCEPTED",
         declinedAt: null,
         declinedRequesterId: null,
      })
   );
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

   return allow(
      "DECLINED",
      updateFrom(record, {
         status: "DECLINED",
         declinedAt: now,
         declinedRequesterId: record.senderId,
      })
   );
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
 * friendship or pending request.
 *
 * Each user's block is stored independently: the first blocker becomes the
 * row's sender, and a block by the other user sets `reciprocalBlock` instead of
 * being dropped. The response is the same plain success either way, so it never
 * reveals an existing block by the other person.
 *
 * A decline cooldown is kept across the block (see `FriendshipRecord`).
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
      if (isBlockedBy(existing, actorId)) return deny("ALREADY_BLOCKED");
      return allow("BLOCKED", updateFrom(existing, { reciprocalBlock: true }));
   }

   // Keep a decline cooldown (DECLINED rows only); other states never hold one.
   const keepsCooldown = existing.status === "DECLINED";
   return allow(
      "BLOCKED",
      updateFrom(existing, {
         senderId: actorId,
         receiverId: targetId,
         status: "BLOCKED",
         reciprocalBlock: false,
         declinedAt: keepsCooldown ? existing.declinedAt : null,
         declinedRequesterId: keepsCooldown
            ? getDeclinedRequesterId(existing)
            : null,
      })
   );
}

/**
 * Removes only the acting user's block (anyone else gets NOT_BLOCKED so a
 * block is never revealed).
 *
 * - The other user also blocks: the row stays BLOCKED with just their block.
 * - Only the actor blocks: the pair starts fresh (row removed), unless a decline
 *   cooldown is still running. Then the row goes back to DECLINED so the
 *   declined requester still has to wait out the remaining time.
 */
export function decideUnblock({
   actorId,
   existing,
   now,
}: {
   actorId: string;
   existing: FriendshipRecord | null;
   now: Date;
}): FriendshipDecision {
   if (isBlank(actorId)) return deny("INVALID_USER");
   if (!existing || !isBlockedBy(existing, actorId)) {
      return deny("NOT_BLOCKED");
   }

   if (existing.reciprocalBlock) {
      const otherUserId =
         existing.senderId === actorId
            ? existing.receiverId
            : existing.senderId;
      return allow(
         "UNBLOCKED",
         updateFrom(existing, {
            senderId: otherUserId,
            receiverId: actorId,
            reciprocalBlock: false,
         })
      );
   }

   const requesterId = getDeclinedRequesterId(existing);
   if (
      requesterId &&
      existing.declinedAt &&
      now.getTime() < getCooldownEndsAt(existing.declinedAt).getTime()
   ) {
      return allow(
         "UNBLOCKED",
         updateFrom(existing, {
            senderId: requesterId,
            receiverId:
               requesterId === existing.senderId
                  ? existing.receiverId
                  : existing.senderId,
            status: "DECLINED",
         })
      );
   }

   return allow("UNBLOCKED", { type: "DELETE" });
}

import {
   MAX_PENDING_OUTGOING_DUELS,
   computeDuelSchedule,
   computeInviteExpiry,
   type DuelSchedule,
   type DuelTerms,
} from "./duel-terms";

/**
 * Pure state machine for duel invitations (#159). The data layer reads the
 * facts (friendship, existing invites, who is busy), asks these functions what
 * to do, and applies the result. Zero framework imports (Law L7).
 */

/** Mirrors the Prisma `DuelStatus` enum. */
export type DuelInviteStatus =
   "PENDING" | "ACCEPTED" | "DECLINED" | "CANCELLED" | "EXPIRED";

export interface DuelInviteRecord {
   challengerId: string;
   opponentId: string;
   status: DuelInviteStatus;
   durationDays: number;
   expiresAt: Date;
}

export type DuelInviteMutation =
   | {
        type: "CREATE";
        challengerId: string;
        opponentId: string;
        terms: DuelTerms;
        expiresAt: Date;
     }
   | { type: "ACCEPT"; respondedAt: Date; schedule: DuelSchedule }
   | {
        type: "CLOSE";
        status: "DECLINED" | "CANCELLED" | "EXPIRED";
        respondedAt: Date;
     };

export type DuelInviteOutcome =
   "INVITED" | "ACCEPTED" | "DECLINED" | "CANCELLED";

export type DuelDenialReason =
   | "INVALID_USER"
   | "SELF_DUEL"
   | "NOT_FRIENDS"
   | "INVITE_ALREADY_PENDING"
   | "TOO_MANY_PENDING"
   | "COOLDOWN_ACTIVE"
   | "NOT_FOUND"
   | "NOT_OPPONENT"
   | "NOT_CHALLENGER"
   | "INVALID_STATE"
   | "EXPIRED"
   | "PARTICIPANT_BUSY";

export type DuelInviteDecision =
   | { ok: true; outcome: DuelInviteOutcome; mutation: DuelInviteMutation }
   | {
        ok: false;
        reason: DuelDenialReason;
        /** Only set for COOLDOWN_ACTIVE: when the challenger may invite again. */
        availableAt?: Date;
     };

function allow(
   outcome: DuelInviteOutcome,
   mutation: DuelInviteMutation
): DuelInviteDecision {
   return { ok: true, outcome, mutation };
}

function deny(reason: DuelDenialReason): DuelInviteDecision {
   return { ok: false, reason };
}

function isBlank(value: string | null | undefined): boolean {
   return !value || value.trim().length === 0;
}

/** True once a PENDING invite can no longer be accepted. */
export function isDuelInviteExpired(
   invite: Pick<DuelInviteRecord, "expiresAt">,
   now: Date
): boolean {
   return now.getTime() >= invite.expiresAt.getTime();
}

/** True when a stored invite should be swept to EXPIRED. */
export function shouldExpireDuelInvite(
   invite: Pick<DuelInviteRecord, "status" | "expiresAt">,
   now: Date
): boolean {
   return invite.status === "PENDING" && isDuelInviteExpired(invite, now);
}

/**
 * `challengerId` invites `opponentId`. Only friends can be challenged, there
 * may be at most one open invite per pair (either direction), and an opponent
 * who just declined is left alone for DUEL_DECLINE_COOLDOWN_HOURS.
 */
export function decideSendDuelInvite({
   challengerId,
   opponentId,
   terms,
   areFriends,
   hasPendingInviteBetween,
   pendingOutgoingCount,
   declineCooldownEndsAt = null,
   now,
}: {
   challengerId: string;
   opponentId: string;
   /** Already validated with `validateDuelTerms`. */
   terms: DuelTerms;
   areFriends: boolean;
   hasPendingInviteBetween: boolean;
   pendingOutgoingCount: number;
   /**
    * When the opponent's most recent decline of an invite from this challenger
    * stops blocking a new one, or null if they never declined (or long ago).
    */
   declineCooldownEndsAt?: Date | null;
   now: Date;
}): DuelInviteDecision {
   if (isBlank(challengerId) || isBlank(opponentId)) {
      return deny("INVALID_USER");
   }
   if (challengerId === opponentId) return deny("SELF_DUEL");
   if (!areFriends) return deny("NOT_FRIENDS");
   if (hasPendingInviteBetween) return deny("INVITE_ALREADY_PENDING");
   if (
      declineCooldownEndsAt &&
      now.getTime() < declineCooldownEndsAt.getTime()
   ) {
      return {
         ok: false,
         reason: "COOLDOWN_ACTIVE",
         availableAt: declineCooldownEndsAt,
      };
   }
   if (pendingOutgoingCount >= MAX_PENDING_OUTGOING_DUELS) {
      return deny("TOO_MANY_PENDING");
   }

   return allow("INVITED", {
      type: "CREATE",
      challengerId,
      opponentId,
      terms,
      expiresAt: computeInviteExpiry(now),
   });
}

/**
 * Both participants' view of an invite: strangers learn nothing about it, so
 * anyone who is not the challenger or the opponent gets NOT_FOUND.
 */
function guardParticipant(
   actorId: string,
   invite: DuelInviteRecord | null
): DuelInviteDecision | null {
   if (isBlank(actorId)) return deny("INVALID_USER");
   if (
      !invite ||
      (actorId !== invite.challengerId && actorId !== invite.opponentId)
   ) {
      return deny("NOT_FOUND");
   }
   return null;
}

/**
 * The opponent accepts. Requires, in order: a still-pending invite that has not
 * expired, a friendship that still stands, and neither duelist being busy in
 * another challenge during the duel (study hours are credited to only one
 * challenge per day, so overlapping would starve one of them).
 *
 * `busyUserIds` are the duelists who already take part in a challenge that
 * shares a UTC day with the duel's window.
 */
export function decideAcceptDuelInvite({
   actorId,
   invite,
   areFriends,
   busyUserIds,
   now,
}: {
   actorId: string;
   invite: DuelInviteRecord | null;
   areFriends: boolean;
   busyUserIds: readonly string[];
   now: Date;
}): DuelInviteDecision {
   const guard = guardParticipant(actorId, invite);
   if (guard) return guard;
   const record = invite as DuelInviteRecord;

   if (actorId !== record.opponentId) return deny("NOT_OPPONENT");
   if (record.status !== "PENDING") return deny("INVALID_STATE");
   if (isDuelInviteExpired(record, now)) return deny("EXPIRED");
   if (!areFriends) return deny("NOT_FRIENDS");
   if (
      busyUserIds.includes(record.challengerId) ||
      busyUserIds.includes(record.opponentId)
   ) {
      return deny("PARTICIPANT_BUSY");
   }

   return allow("ACCEPTED", {
      type: "ACCEPT",
      respondedAt: now,
      schedule: computeDuelSchedule(now, record.durationDays),
   });
}

/** The opponent turns the invite down. */
export function decideDeclineDuelInvite({
   actorId,
   invite,
   now,
}: {
   actorId: string;
   invite: DuelInviteRecord | null;
   now: Date;
}): DuelInviteDecision {
   const guard = guardParticipant(actorId, invite);
   if (guard) return guard;
   const record = invite as DuelInviteRecord;

   if (actorId !== record.opponentId) return deny("NOT_OPPONENT");
   if (record.status !== "PENDING") return deny("INVALID_STATE");

   return allow("DECLINED", {
      type: "CLOSE",
      status: "DECLINED",
      respondedAt: now,
   });
}

/** The challenger withdraws their own pending invite. */
export function decideCancelDuelInvite({
   actorId,
   invite,
   now,
}: {
   actorId: string;
   invite: DuelInviteRecord | null;
   now: Date;
}): DuelInviteDecision {
   const guard = guardParticipant(actorId, invite);
   if (guard) return guard;
   const record = invite as DuelInviteRecord;

   if (actorId !== record.challengerId) return deny("NOT_CHALLENGER");
   if (record.status !== "PENDING") return deny("INVALID_STATE");

   return allow("CANCELLED", {
      type: "CLOSE",
      status: "CANCELLED",
      respondedAt: now,
   });
}

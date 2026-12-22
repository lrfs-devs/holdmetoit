"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toClientError } from "@/core/errors";
import { requireSessionUser } from "@/features/auth/api/require-session";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";
import {
   findFriendshipBetween,
   listAcceptedFriends,
   listBlockedUsers,
   listIncomingRequests,
   listOutgoingRequests,
   userExists,
   type FriendshipPage,
} from "../data/friendship.repository";
import { performFriendshipAction } from "../data/friendship.service";
import {
   decideAcceptRequest,
   decideBlock,
   decideCancelRequest,
   decideDeclineRequest,
   decideSendRequest,
   decideUnblock,
   decideUnfriend,
} from "../domain/friendship";
import { describeFriendshipDenial } from "../domain/friendship-denials";
import {
   getRelationshipState,
   type RelationshipState,
} from "../domain/friendship-state";
import type {
   FriendshipDecision,
   FriendshipOutcome,
} from "../domain/friendship.types";

/**
 * Friend request server actions (#145).
 *
 * Security model:
 * - The ACTING user always comes from the session, never from client input.
 *   Every action takes only the OTHER person's id, so one user can never act
 *   as another.
 * - Input is validated with Zod; unknown fields are ignored.
 * - Business rules live in the pure domain layer; these actions only wire
 *   auth, validation, persistence and messaging together.
 */

const targetSchema = z.object({
   userId: z.string().trim().min(1, "A user is required.").max(64),
});

export type FriendActionResult =
   | { ok: true; outcome: FriendshipOutcome }
   | { ok: false; code: string; message: string; availableAt?: Date };

/** The four lists on the friends page. */
export type FriendsListKey = "friends" | "incoming" | "outgoing" | "blocked";

/** First page of each list; `nextCursor` says whether more rows exist. */
export type FriendsOverview = Record<FriendsListKey, FriendshipPage>;

const EMPTY_PAGE: FriendshipPage = { items: [], nextCursor: null };

const EMPTY_OVERVIEW: FriendsOverview = {
   friends: EMPTY_PAGE,
   incoming: EMPTY_PAGE,
   outgoing: EMPTY_PAGE,
   blocked: EMPTY_PAGE,
};

const LIST_READERS: Record<
   FriendsListKey,
   (
      userId: string,
      options?: { cursor?: string | null }
   ) => Promise<FriendshipPage>
> = {
   friends: listAcceptedFriends,
   incoming: listIncomingRequests,
   outgoing: listOutgoingRequests,
   blocked: listBlockedUsers,
};

const loadMoreSchema = z.object({
   list: z.enum(["friends", "incoming", "outgoing", "blocked"]),
   cursor: z.string().min(1).max(128),
});

/**
 * Kill switch (`friends_system_v1`). Every friends action checks the flag
 * first, so DISABLED stops requests, DMs and list loading immediately.
 */
const FEATURE_DISABLED = {
   ok: false,
   code: "FEATURE_DISABLED",
   message: "Friends are currently unavailable.",
} as const;

const INVALID_INPUT = {
   ok: false,
   code: "INVALID_INPUT",
   message: "That request wasn't valid. Please try again.",
} as const;

function toFailure(error: unknown, scope: string) {
   const isAuthError =
      typeof error === "object" &&
      error !== null &&
      (error as { name?: unknown }).name === "AuthError";

   const clientError = toClientError(error, {
      scope,
      defaultCode: "FRIEND_ACTION_FAILED",
      defaultMessage: "We couldn't update your friends. Please try again.",
      // Signed-out callers are expected traffic, not an error worth alerting on.
      log: !isAuthError,
   });

   return {
      ok: false as const,
      code: isAuthError ? "UNAUTHORIZED" : clientError.code,
      message: clientError.message,
   };
}

interface MutationContext {
   actorId: string;
   targetId: string;
   now: Date;
}

async function runMutation(
   scope: string,
   input: unknown,
   options: { requireTargetExists?: boolean; requireTargetEnabled?: boolean },
   run: (context: MutationContext) => Promise<FriendshipDecision>
): Promise<FriendActionResult> {
   try {
      const actor = await requireSessionUser();
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.friends))) {
         return FEATURE_DISABLED;
      }

      const parsed = targetSchema.safeParse(input);
      if (!parsed.success) return INVALID_INPUT;
      const targetId = parsed.data.userId;
      const now = new Date();

      // Self-targeting is rejected by the domain (SELF_ACTION); skip the lookup.
      if (
         options.requireTargetExists &&
         targetId !== actor.id &&
         !(await userExists(targetId))
      ) {
         return {
            ok: false,
            code: "USER_NOT_FOUND",
            message: "We couldn't find that user.",
         };
      }

      // During a TARGETED rollout, never send a request (and its DM, which
      // links to a locked page) to someone the feature is not enabled for.
      // Reported neutrally, exactly like any other unavailable recipient.
      if (
         options.requireTargetEnabled &&
         targetId !== actor.id &&
         !(await isFeatureEnabled(FEATURE_FLAG_KEYS.friends, {
            userId: targetId,
         }))
      ) {
         const denial = describeFriendshipDenial("REQUEST_UNAVAILABLE");
         return { ok: false, code: denial.code, message: denial.message };
      }

      const decision = await run({ actorId: actor.id, targetId, now });

      if (!decision.ok) {
         const denial = describeFriendshipDenial(decision.reason, {
            availableAt: decision.availableAt,
            now,
         });
         return {
            ok: false,
            code: denial.code,
            message: denial.message,
            ...(decision.availableAt
               ? { availableAt: decision.availableAt }
               : {}),
         };
      }

      revalidatePath("/friends");
      return { ok: true, outcome: decision.outcome };
   } catch (error) {
      return toFailure(error, scope);
   }
}

/** Send (or re-send) a friend request to `userId`. */
export async function sendFriendRequestAction(
   input: unknown
): Promise<FriendActionResult> {
   return runMutation(
      "friends.send",
      input,
      { requireTargetExists: true, requireTargetEnabled: true },
      ({ actorId, targetId, now }) =>
         // The pending-request cap is counted inside the transaction (fresh on
         // every retry) so simultaneous sends cannot all pass at the limit.
         performFriendshipAction(
            { userId: actorId, otherUserId: targetId },
            (existing, { pendingOutgoingCount }) =>
               decideSendRequest({
                  requesterId: actorId,
                  targetId,
                  existing,
                  now,
                  pendingOutgoingCount,
               }),
            { countPendingOutgoing: true }
         )
   );
}

/** Accept the pending request that `userId` sent to you. */
export async function acceptFriendRequestAction(
   input: unknown
): Promise<FriendActionResult> {
   return runMutation("friends.accept", input, {}, ({ actorId, targetId }) =>
      performFriendshipAction(
         { userId: actorId, otherUserId: targetId },
         (existing) => decideAcceptRequest({ actorId, existing })
      )
   );
}

/** Decline the pending request that `userId` sent to you (starts a 7-day cooldown). */
export async function declineFriendRequestAction(
   input: unknown
): Promise<FriendActionResult> {
   return runMutation(
      "friends.decline",
      input,
      {},
      ({ actorId, targetId, now }) =>
         performFriendshipAction(
            { userId: actorId, otherUserId: targetId },
            (existing) => decideDeclineRequest({ actorId, existing, now })
         )
   );
}

/** Withdraw the pending request you sent to `userId`. */
export async function cancelFriendRequestAction(
   input: unknown
): Promise<FriendActionResult> {
   return runMutation("friends.cancel", input, {}, ({ actorId, targetId }) =>
      performFriendshipAction(
         { userId: actorId, otherUserId: targetId },
         (existing) => decideCancelRequest({ actorId, existing })
      )
   );
}

/** Remove `userId` from your friends. */
export async function removeFriendAction(
   input: unknown
): Promise<FriendActionResult> {
   return runMutation("friends.remove", input, {}, ({ actorId, targetId }) =>
      performFriendshipAction(
         { userId: actorId, otherUserId: targetId },
         (existing) => decideUnfriend({ actorId, existing })
      )
   );
}

/** Block `userId`: ends any friendship or request and stops future requests. */
export async function blockUserAction(
   input: unknown
): Promise<FriendActionResult> {
   return runMutation(
      "friends.block",
      input,
      { requireTargetExists: true },
      ({ actorId, targetId }) =>
         performFriendshipAction(
            { userId: actorId, otherUserId: targetId },
            (existing) => decideBlock({ actorId, targetId, existing })
         )
   );
}

/** Unblock a user you previously blocked. */
export async function unblockUserAction(
   input: unknown
): Promise<FriendActionResult> {
   return runMutation(
      "friends.unblock",
      input,
      {},
      ({ actorId, targetId, now }) =>
         performFriendshipAction(
            { userId: actorId, otherUserId: targetId },
            (existing) => decideUnblock({ actorId, existing, now })
         )
   );
}

/** Everything the friends page needs: the first page of each list. */
export async function getFriendsOverviewAction(): Promise<
   | { ok: true; data: FriendsOverview }
   | { ok: false; code: string; message: string; data: FriendsOverview }
> {
   try {
      const user = await requireSessionUser();
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.friends))) {
         return { ...FEATURE_DISABLED, data: EMPTY_OVERVIEW };
      }
      const [friends, incoming, outgoing, blocked] = await Promise.all([
         LIST_READERS.friends(user.id),
         LIST_READERS.incoming(user.id),
         LIST_READERS.outgoing(user.id),
         LIST_READERS.blocked(user.id),
      ]);
      return { ok: true, data: { friends, incoming, outgoing, blocked } };
   } catch (error) {
      return { ...toFailure(error, "friends.overview"), data: EMPTY_OVERVIEW };
   }
}

/** The next page of one friends-page list, after the `cursor` of the last one. */
export async function loadMoreFriendsAction(
   input: unknown
): Promise<
   | { ok: true; data: FriendshipPage }
   | { ok: false; code: string; message: string }
> {
   try {
      const user = await requireSessionUser();
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.friends))) {
         return FEATURE_DISABLED;
      }
      const parsed = loadMoreSchema.safeParse(input);
      if (!parsed.success) return INVALID_INPUT;

      const data = await LIST_READERS[parsed.data.list](user.id, {
         cursor: parsed.data.cursor,
      });
      return { ok: true, data };
   } catch (error) {
      return toFailure(error, "friends.loadMore");
   }
}

/** Your relationship with `userId`, for the Add Friend button on a profile. */
export async function getFriendshipStateAction(
   input: unknown
): Promise<
   | { ok: true; data: RelationshipState }
   | { ok: false; code: string; message: string }
> {
   try {
      const user = await requireSessionUser();
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.friends))) {
         return FEATURE_DISABLED;
      }
      const parsed = targetSchema.safeParse(input);
      if (!parsed.success) return INVALID_INPUT;

      const existing = await findFriendshipBetween(user.id, parsed.data.userId);
      return {
         ok: true,
         data: getRelationshipState({
            viewerId: user.id,
            targetId: parsed.data.userId,
            existing,
            now: new Date(),
         }),
      };
   } catch (error) {
      return toFailure(error, "friends.state");
   }
}

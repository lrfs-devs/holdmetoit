import { beforeEach, describe, expect, it, vi } from "vitest";
import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/features/auth/api/require-session";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";
import {
   acceptFriendRequestAction,
   blockUserAction,
   cancelFriendRequestAction,
   declineFriendRequestAction,
   getFriendsOverviewAction,
   getFriendshipStateAction,
   loadMoreFriendsAction,
   removeFriendAction,
   sendFriendRequestAction,
   unblockUserAction,
} from "./friendship.actions";
import {
   findFriendshipBetween,
   listAcceptedFriends,
   listBlockedUsers,
   listIncomingRequests,
   listOutgoingRequests,
   userExists,
} from "../data/friendship.repository";
import { performFriendshipAction } from "../data/friendship.service";
import { MAX_PENDING_OUTGOING_REQUESTS } from "../domain/friendship";
import type {
   FriendshipDecision,
   FriendshipRecord,
   FriendshipStatus,
} from "../domain/friendship.types";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/feature-flags/api/server", () => ({
   isFeatureEnabled: vi.fn(),
}));
vi.mock("@/features/auth/api/require-session", () => ({
   requireSessionUser: vi.fn(),
}));
vi.mock("../data/friendship.service", () => ({
   performFriendshipAction: vi.fn(),
}));
vi.mock("../data/friendship.repository", () => ({
   findFriendshipBetween: vi.fn(),
   listAcceptedFriends: vi.fn(),
   listBlockedUsers: vi.fn(),
   listIncomingRequests: vi.fn(),
   listOutgoingRequests: vi.fn(),
   userExists: vi.fn(),
}));

const ALICE = "user_alice";
const BOB = "user_bob";

function record(
   status: FriendshipStatus,
   senderId = ALICE,
   receiverId = BOB,
   declinedAt: Date | null = null
): FriendshipRecord {
   return { senderId, receiverId, status, declinedAt };
}

const allowed = (outcome = "REQUEST_SENT"): FriendshipDecision =>
   ({
      ok: true,
      outcome,
      mutation: { type: "NOOP" },
   }) as FriendshipDecision;

type Decide = (
   existing: FriendshipRecord | null,
   context?: { pendingOutgoingCount: number }
) => FriendshipDecision;

/** The decider an action handed to performFriendshipAction. */
function capturedDecider(): Decide {
   return vi.mocked(performFriendshipAction).mock.calls[0][1] as Decide;
}

describe("friendship actions", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(requireSessionUser).mockResolvedValue({ id: ALICE } as never);
      vi.mocked(performFriendshipAction).mockResolvedValue(allowed());
      vi.mocked(userExists).mockResolvedValue(true);
      vi.mocked(isFeatureEnabled).mockResolvedValue(true);
   });

   const mutations = [
      ["send", sendFriendRequestAction],
      ["accept", acceptFriendRequestAction],
      ["decline", declineFriendRequestAction],
      ["cancel", cancelFriendRequestAction],
      ["remove", removeFriendAction],
      ["block", blockUserAction],
      ["unblock", unblockUserAction],
   ] as const;

   describe.each(mutations)("%s", (_name, action) => {
      it("acts as the SESSION user on the given target and revalidates", async () => {
         const result = await action({ userId: BOB });

         expect(result).toEqual({ ok: true, outcome: "REQUEST_SENT" });
         expect(performFriendshipAction).toHaveBeenCalledWith(
            { userId: ALICE, otherUserId: BOB },
            expect.any(Function),
            ...(_name === "send" ? [{ countPendingOutgoing: true }] : [])
         );
         expect(revalidatePath).toHaveBeenCalledWith("/friends");
      });

      it("ignores any acting-user fields smuggled into the input", async () => {
         await action({ userId: BOB, actorId: "evil", senderId: "evil" });

         expect(performFriendshipAction).toHaveBeenCalledWith(
            { userId: ALICE, otherUserId: BOB },
            expect.any(Function),
            ...(_name === "send" ? [{ countPendingOutgoing: true }] : [])
         );
      });

      it.each([
         ["null", null],
         ["a string", "bob"],
         ["a number", 42],
         ["no userId", {}],
         ["an empty userId", { userId: "" }],
         ["a blank userId", { userId: "   " }],
         ["a non-string userId", { userId: 123 }],
         ["an oversized userId", { userId: "x".repeat(65) }],
      ])("rejects %s without doing anything", async (_label, input) => {
         const result = await action(input);

         expect(result).toMatchObject({ ok: false, code: "INVALID_INPUT" });
         expect(performFriendshipAction).not.toHaveBeenCalled();
         expect(revalidatePath).not.toHaveBeenCalled();
      });

      it("returns UNAUTHORIZED for signed-out callers and does nothing", async () => {
         vi.mocked(requireSessionUser).mockRejectedValue(
            Object.assign(new Error("You must sign in to continue."), {
               name: "AuthError",
            })
         );

         const result = await action({ userId: BOB });

         expect(result).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
         expect(performFriendshipAction).not.toHaveBeenCalled();
      });

      it("maps denials to safe codes and does not revalidate", async () => {
         vi.mocked(performFriendshipAction).mockResolvedValue({
            ok: false,
            reason: "NOT_FOUND",
         });

         const result = await action({ userId: BOB });

         expect(result).toEqual({
            ok: false,
            code: "NOT_FOUND",
            message: "That friend request no longer exists.",
         });
         expect(revalidatePath).not.toHaveBeenCalled();
      });

      it("hides internal errors behind a generic message", async () => {
         vi.mocked(performFriendshipAction).mockRejectedValue(
            new Error("connect ECONNREFUSED 10.0.0.5:5432 password=hunter2")
         );

         const result = await action({ userId: BOB });

         expect(result).toMatchObject({
            ok: false,
            code: "FRIEND_ACTION_FAILED",
         });
         expect(JSON.stringify(result)).not.toMatch(
            /ECONNREFUSED|hunter2|10\.0/
         );
         expect(revalidatePath).not.toHaveBeenCalled();
      });
   });

   describe("friends feature flag (kill switch)", () => {
      const mutationsUnderTest = [
         ["send", sendFriendRequestAction],
         ["accept", acceptFriendRequestAction],
         ["decline", declineFriendRequestAction],
         ["cancel", cancelFriendRequestAction],
         ["remove", removeFriendAction],
         ["block", blockUserAction],
         ["unblock", unblockUserAction],
      ] as const;

      beforeEach(() => {
         vi.mocked(isFeatureEnabled).mockResolvedValue(false);
      });

      it.each(mutationsUnderTest)(
         "%s returns FEATURE_DISABLED and changes nothing",
         async (_name, action) => {
            const result = await action({ userId: BOB });

            expect(result).toEqual({
               ok: false,
               code: "FEATURE_DISABLED",
               message: "Friends are currently unavailable.",
            });
            expect(isFeatureEnabled).toHaveBeenCalledWith(
               FEATURE_FLAG_KEYS.friends
            );
            expect(userExists).not.toHaveBeenCalled();
            expect(performFriendshipAction).not.toHaveBeenCalled();
            expect(revalidatePath).not.toHaveBeenCalled();
         }
      );

      it("the overview returns empty lists and never queries them", async () => {
         const result = await getFriendsOverviewAction();

         expect(result).toMatchObject({
            ok: false,
            code: "FEATURE_DISABLED",
            data: {
               friends: { items: [], nextCursor: null },
               incoming: { items: [], nextCursor: null },
               outgoing: { items: [], nextCursor: null },
               blocked: { items: [], nextCursor: null },
            },
         });
         expect(listAcceptedFriends).not.toHaveBeenCalled();
         expect(listIncomingRequests).not.toHaveBeenCalled();
         expect(listOutgoingRequests).not.toHaveBeenCalled();
         expect(listBlockedUsers).not.toHaveBeenCalled();
      });

      it("load-more and relationship state are disabled too", async () => {
         expect(
            await loadMoreFriendsAction({ list: "friends", cursor: "abc" })
         ).toMatchObject({ ok: false, code: "FEATURE_DISABLED" });
         expect(await getFriendshipStateAction({ userId: BOB })).toMatchObject({
            ok: false,
            code: "FEATURE_DISABLED",
         });
         expect(listAcceptedFriends).not.toHaveBeenCalled();
         expect(findFriendshipBetween).not.toHaveBeenCalled();
      });

      it("signed-out callers still get UNAUTHORIZED, not a flag message", async () => {
         vi.mocked(requireSessionUser).mockRejectedValue(
            Object.assign(new Error("You must sign in to continue."), {
               name: "AuthError",
            })
         );

         expect(await sendFriendRequestAction({ userId: BOB })).toMatchObject({
            code: "UNAUTHORIZED",
         });
      });
   });

   describe("targeted rollout: recipient must have the feature too", () => {
      it("evaluates the flag for the recipient, not just the sender", async () => {
         await sendFriendRequestAction({ userId: BOB });

         expect(isFeatureEnabled).toHaveBeenCalledWith(
            FEATURE_FLAG_KEYS.friends,
            { userId: BOB }
         );
      });

      it("refuses neutrally when the recipient is not enabled (no row, no DM)", async () => {
         vi.mocked(isFeatureEnabled).mockImplementation(
            async (_key, context) => context?.userId !== BOB
         );

         const result = await sendFriendRequestAction({ userId: BOB });

         expect(result).toEqual({
            ok: false,
            code: "REQUEST_UNAVAILABLE",
            message: "Unable to send a friend request to this user.",
         });
         expect(performFriendshipAction).not.toHaveBeenCalled();
      });

      it("does not apply the recipient check to other actions", async () => {
         vi.mocked(isFeatureEnabled).mockImplementation(
            async (_key, context) => context?.userId !== BOB
         );

         expect(await acceptFriendRequestAction({ userId: BOB })).toMatchObject(
            {
               ok: true,
            }
         );
         expect(await blockUserAction({ userId: BOB })).toMatchObject({
            ok: true,
         });
      });
   });

   describe("domain wiring (the decider each action passes)", () => {
      it("send: asks for the pending count inside the transaction, and respects the cap", async () => {
         await sendFriendRequestAction({ userId: BOB });
         // The count comes from the transaction's context, not a separate read.
         expect(
            capturedDecider()(null, { pendingOutgoingCount: 0 })
         ).toMatchObject({
            ok: true,
            outcome: "REQUEST_SENT",
         });
         expect(
            capturedDecider()(null, {
               pendingOutgoingCount: MAX_PENDING_OUTGOING_REQUESTS - 1,
            })
         ).toMatchObject({ ok: true, outcome: "REQUEST_SENT" });
         expect(
            capturedDecider()(null, {
               pendingOutgoingCount: MAX_PENDING_OUTGOING_REQUESTS,
            })
         ).toEqual({ ok: false, reason: "TOO_MANY_PENDING" });
      });

      it("send: rejects a request to yourself via the domain", async () => {
         await sendFriendRequestAction({ userId: ALICE });

         expect(userExists).not.toHaveBeenCalled();
         expect(capturedDecider()(null, { pendingOutgoingCount: 0 })).toEqual({
            ok: false,
            reason: "SELF_ACTION",
         });
      });

      it("accept: only the receiver can accept", async () => {
         await acceptFriendRequestAction({ userId: BOB });
         // Alice (actor) is the SENDER of this row, so she may not accept it.
         expect(capturedDecider()(record("PENDING", ALICE, BOB))).toEqual({
            ok: false,
            reason: "NOT_RECEIVER",
         });
         expect(capturedDecider()(record("PENDING", BOB, ALICE))).toMatchObject(
            {
               ok: true,
               outcome: "ACCEPTED",
            }
         );
      });

      it("decline: the receiver declines", async () => {
         await declineFriendRequestAction({ userId: BOB });
         expect(capturedDecider()(record("PENDING", BOB, ALICE))).toMatchObject(
            {
               ok: true,
               outcome: "DECLINED",
            }
         );
      });

      it("cancel: only the sender cancels", async () => {
         await cancelFriendRequestAction({ userId: BOB });
         expect(capturedDecider()(record("PENDING", ALICE, BOB))).toMatchObject(
            {
               ok: true,
               outcome: "CANCELLED",
            }
         );
         expect(capturedDecider()(record("PENDING", BOB, ALICE))).toEqual({
            ok: false,
            reason: "NOT_SENDER",
         });
      });

      it("remove: unfriends an accepted friendship", async () => {
         await removeFriendAction({ userId: BOB });
         expect(
            capturedDecider()(record("ACCEPTED", BOB, ALICE))
         ).toMatchObject({
            ok: true,
            outcome: "UNFRIENDED",
         });
      });

      it("block / unblock: only the blocker can unblock", async () => {
         await blockUserAction({ userId: BOB });
         expect(capturedDecider()(null)).toMatchObject({
            ok: true,
            outcome: "BLOCKED",
         });

         vi.clearAllMocks();
         vi.mocked(requireSessionUser).mockResolvedValue({
            id: ALICE,
         } as never);
         vi.mocked(performFriendshipAction).mockResolvedValue(allowed());
         await unblockUserAction({ userId: BOB });
         expect(capturedDecider()(record("BLOCKED", ALICE, BOB))).toMatchObject(
            {
               ok: true,
               outcome: "UNBLOCKED",
            }
         );
         expect(capturedDecider()(record("BLOCKED", BOB, ALICE))).toEqual({
            ok: false,
            reason: "NOT_BLOCKED",
         });
      });

      it("unblock: keeps a running decline cooldown (uses the action's clock)", async () => {
         await unblockUserAction({ userId: BOB });
         const justDeclined = new Date(Date.now() - 60 * 1000);
         const blocked: FriendshipRecord = {
            ...record("BLOCKED", ALICE, BOB, justDeclined),
            declinedRequesterId: ALICE,
         };

         expect(capturedDecider()(blocked)).toMatchObject({
            ok: true,
            outcome: "UNBLOCKED",
            mutation: { type: "UPDATE", status: "DECLINED", senderId: ALICE },
         });
      });
   });

   describe("target existence", () => {
      it.each([
         ["send", sendFriendRequestAction],
         ["block", blockUserAction],
      ] as const)(
         "%s reports USER_NOT_FOUND for an unknown user",
         async (_n, action) => {
            vi.mocked(userExists).mockResolvedValue(false);

            expect(await action({ userId: "ghost" })).toEqual({
               ok: false,
               code: "USER_NOT_FOUND",
               message: "We couldn't find that user.",
            });
            expect(performFriendshipAction).not.toHaveBeenCalled();
         }
      );
   });

   describe("cooldown denials", () => {
      it("include when the requester can try again", async () => {
         const availableAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
         vi.mocked(performFriendshipAction).mockResolvedValue({
            ok: false,
            reason: "COOLDOWN_ACTIVE",
            availableAt,
         });

         const result = await sendFriendRequestAction({ userId: BOB });

         expect(result).toMatchObject({
            ok: false,
            code: "COOLDOWN_ACTIVE",
            availableAt,
         });
         expect((result as { message: string }).message).toMatch(/3 days/);
      });
   });

   describe("getFriendsOverviewAction", () => {
      const item = (id: string) => ({
         friendshipId: `fr_${id}`,
         updatedAt: new Date(),
         user: { id, username: id, displayName: id, image: null },
      });
      const page = (id: string, nextCursor: string | null = null) => ({
         items: [item(id)],
         nextCursor,
      });

      it("loads the first page of all four lists for the session user only", async () => {
         vi.mocked(listAcceptedFriends).mockResolvedValue(
            page("f", "cursor_f")
         );
         vi.mocked(listIncomingRequests).mockResolvedValue(page("i"));
         vi.mocked(listOutgoingRequests).mockResolvedValue(page("o"));
         vi.mocked(listBlockedUsers).mockResolvedValue(page("b"));

         const result = await getFriendsOverviewAction();

         expect(result).toMatchObject({
            ok: true,
            data: {
               friends: {
                  items: [expect.objectContaining({ friendshipId: "fr_f" })],
                  nextCursor: "cursor_f",
               },
               incoming: {
                  items: [expect.objectContaining({ friendshipId: "fr_i" })],
                  nextCursor: null,
               },
               outgoing: {
                  items: [expect.objectContaining({ friendshipId: "fr_o" })],
               },
               blocked: {
                  items: [expect.objectContaining({ friendshipId: "fr_b" })],
               },
            },
         });
         for (const fn of [
            listAcceptedFriends,
            listIncomingRequests,
            listOutgoingRequests,
            listBlockedUsers,
         ]) {
            expect(fn).toHaveBeenCalledWith(ALICE);
         }
      });

      it("returns empty lists and a safe error when signed out or failing", async () => {
         vi.mocked(requireSessionUser).mockRejectedValue(
            Object.assign(new Error("You must sign in to continue."), {
               name: "AuthError",
            })
         );

         expect(await getFriendsOverviewAction()).toEqual({
            ok: false,
            code: "UNAUTHORIZED",
            message: "You must sign in to continue.",
            data: {
               friends: { items: [], nextCursor: null },
               incoming: { items: [], nextCursor: null },
               outgoing: { items: [], nextCursor: null },
               blocked: { items: [], nextCursor: null },
            },
         });

         vi.mocked(requireSessionUser).mockResolvedValue({
            id: ALICE,
         } as never);
         vi.mocked(listAcceptedFriends).mockRejectedValue(
            new Error("db secret")
         );

         const failed = await getFriendsOverviewAction();
         expect(failed).toMatchObject({
            ok: false,
            code: "FRIEND_ACTION_FAILED",
         });
         expect(JSON.stringify(failed)).not.toContain("db secret");
      });
   });

   describe("loadMoreFriendsAction", () => {
      const nextPage = {
         items: [
            {
               friendshipId: "fr_101",
               updatedAt: new Date(),
               user: {
                  id: "u101",
                  username: "u",
                  displayName: "U",
                  image: null,
               },
            },
         ],
         nextCursor: null,
      };

      it.each([
         ["friends", listAcceptedFriends],
         ["incoming", listIncomingRequests],
         ["outgoing", listOutgoingRequests],
         ["blocked", listBlockedUsers],
      ] as const)(
         "reads the next %s page for the session user",
         async (list, reader) => {
            vi.mocked(reader).mockResolvedValue(nextPage);

            const result = await loadMoreFriendsAction({
               list,
               cursor: "2026-12-16T10:00:00.000Z|fr_100",
               userId: "evil",
            });

            expect(result).toEqual({ ok: true, data: nextPage });
            expect(reader).toHaveBeenCalledWith(ALICE, {
               cursor: "2026-12-16T10:00:00.000Z|fr_100",
            });
         }
      );

      it.each([
         ["null", null],
         ["an unknown list", { list: "everyone", cursor: "x" }],
         ["a missing cursor", { list: "friends" }],
         ["an empty cursor", { list: "friends", cursor: "" }],
         ["an oversized cursor", { list: "friends", cursor: "x".repeat(129) }],
      ])("rejects %s without reading anything", async (_label, input) => {
         expect(await loadMoreFriendsAction(input)).toMatchObject({
            ok: false,
            code: "INVALID_INPUT",
         });
         expect(listAcceptedFriends).not.toHaveBeenCalled();
      });

      it("returns a safe error when signed out or failing", async () => {
         vi.mocked(requireSessionUser).mockRejectedValue(
            Object.assign(new Error("You must sign in to continue."), {
               name: "AuthError",
            })
         );
         expect(
            await loadMoreFriendsAction({ list: "friends", cursor: "x" })
         ).toMatchObject({ ok: false, code: "UNAUTHORIZED" });

         vi.mocked(requireSessionUser).mockResolvedValue({
            id: ALICE,
         } as never);
         vi.mocked(listAcceptedFriends).mockRejectedValue(
            new Error("db secret")
         );
         const failed = await loadMoreFriendsAction({
            list: "friends",
            cursor: "x",
         });
         expect(failed).toMatchObject({
            ok: false,
            code: "FRIEND_ACTION_FAILED",
         });
         expect(JSON.stringify(failed)).not.toContain("db secret");
      });
   });

   describe("getFriendshipStateAction", () => {
      it("returns the viewer's relationship with the target", async () => {
         vi.mocked(findFriendshipBetween).mockResolvedValue(
            record("PENDING", BOB, ALICE) as never
         );

         expect(await getFriendshipStateAction({ userId: BOB })).toEqual({
            ok: true,
            data: { state: "REQUEST_RECEIVED" },
         });
         expect(findFriendshipBetween).toHaveBeenCalledWith(ALICE, BOB);
      });

      it("hides a block placed by the other person", async () => {
         vi.mocked(findFriendshipBetween).mockResolvedValue(
            record("BLOCKED", BOB, ALICE) as never
         );

         expect(await getFriendshipStateAction({ userId: BOB })).toEqual({
            ok: true,
            data: { state: "NONE" },
         });
      });

      it("rejects invalid input", async () => {
         expect(await getFriendshipStateAction({})).toMatchObject({
            ok: false,
            code: "INVALID_INPUT",
         });
         expect(findFriendshipBetween).not.toHaveBeenCalled();
      });
   });
});

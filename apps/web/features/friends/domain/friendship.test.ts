import { describe, expect, it } from "vitest";
import {
   FRIEND_REQUEST_COOLDOWN_DAYS,
   MAX_PENDING_OUTGOING_REQUESTS,
   decideAcceptRequest,
   decideBlock,
   decideCancelRequest,
   decideDeclineRequest,
   decideSendRequest,
   decideUnblock,
   decideUnfriend,
   getCooldownEndsAt,
   isAcceptedFriendship,
} from "./friendship";
import type {
   FriendshipDecision,
   FriendshipRecord,
   FriendshipStatus,
} from "./friendship.types";

const ALICE = "user_alice";
const BOB = "user_bob";
const NOW = new Date("2026-12-16T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function record(
   status: FriendshipStatus,
   senderId = ALICE,
   receiverId = BOB,
   declinedAt: Date | null = null,
   extra: Partial<FriendshipRecord> = {}
): FriendshipRecord {
   return { senderId, receiverId, status, declinedAt, ...extra };
}

/** Applies a decision's mutation to an in-memory row, like the repository would. */
function applyDecision(
   existing: FriendshipRecord | null,
   decision: FriendshipDecision
): FriendshipRecord | null {
   if (!decision.ok) throw new Error(`denied: ${decision.reason}`);
   const { mutation } = decision;
   switch (mutation.type) {
      case "CREATE":
         return {
            senderId: mutation.senderId,
            receiverId: mutation.receiverId,
            status: mutation.status,
            declinedAt: null,
            reciprocalBlock: false,
            declinedRequesterId: null,
         };
      case "UPDATE":
         return {
            senderId: mutation.senderId,
            receiverId: mutation.receiverId,
            status: mutation.status,
            declinedAt: mutation.declinedAt,
            reciprocalBlock: mutation.reciprocalBlock,
            declinedRequesterId: mutation.declinedRequesterId,
         };
      case "DELETE":
         return null;
      case "NOOP":
         return existing;
   }
}

function daysAgo(days: number): Date {
   return new Date(NOW.getTime() - days * DAY_MS);
}

describe("getCooldownEndsAt / isAcceptedFriendship", () => {
   it("uses a 7 day default cooldown", () => {
      expect(FRIEND_REQUEST_COOLDOWN_DAYS).toBe(7);
      expect(getCooldownEndsAt(NOW).getTime()).toBe(NOW.getTime() + 7 * DAY_MS);
   });

   it("supports a custom cooldown length", () => {
      expect(getCooldownEndsAt(NOW, 1).getTime()).toBe(NOW.getTime() + DAY_MS);
   });

   it("only treats ACCEPTED rows as friendship", () => {
      expect(isAcceptedFriendship(record("ACCEPTED"))).toBe(true);
      expect(isAcceptedFriendship(record("PENDING"))).toBe(false);
      expect(isAcceptedFriendship(record("DECLINED"))).toBe(false);
      expect(isAcceptedFriendship(record("BLOCKED"))).toBe(false);
      expect(isAcceptedFriendship(null)).toBe(false);
   });
});

describe("decideSendRequest", () => {
   const send = (
      existing: FriendshipRecord | null,
      requesterId = ALICE,
      targetId = BOB
   ) => decideSendRequest({ requesterId, targetId, existing, now: NOW });

   it("rejects blank ids and self-requests", () => {
      expect(send(null, "", BOB)).toEqual({
         ok: false,
         reason: "INVALID_USER",
      });
      expect(send(null, ALICE, "  ")).toEqual({
         ok: false,
         reason: "INVALID_USER",
      });
      expect(send(null, ALICE, ALICE)).toEqual({
         ok: false,
         reason: "SELF_ACTION",
      });
   });

   it("creates a PENDING request when no row exists", () => {
      expect(send(null)).toEqual({
         ok: true,
         outcome: "REQUEST_SENT",
         mutation: {
            type: "CREATE",
            senderId: ALICE,
            receiverId: BOB,
            status: "PENDING",
         },
      });
   });

   it("rejects a duplicate pending request from the same sender", () => {
      expect(send(record("PENDING", ALICE, BOB))).toEqual({
         ok: false,
         reason: "ALREADY_PENDING",
      });
   });

   it("auto-accepts when the other person already asked", () => {
      expect(send(record("PENDING", BOB, ALICE))).toEqual({
         ok: true,
         outcome: "AUTO_ACCEPTED",
         mutation: {
            type: "UPDATE",
            senderId: BOB,
            receiverId: ALICE,
            status: "ACCEPTED",
            declinedAt: null,
            reciprocalBlock: false,
            declinedRequesterId: null,
         },
      });
   });

   it("rejects when already friends, in either direction", () => {
      expect(send(record("ACCEPTED", ALICE, BOB))).toEqual({
         ok: false,
         reason: "ALREADY_FRIENDS",
      });
      expect(send(record("ACCEPTED", BOB, ALICE))).toEqual({
         ok: false,
         reason: "ALREADY_FRIENDS",
      });
   });

   describe("blocking", () => {
      it("tells the blocker to unblock first", () => {
         expect(send(record("BLOCKED", ALICE, BOB))).toEqual({
            ok: false,
            reason: "BLOCKED_BY_YOU",
         });
      });

      it("gives the blocked user a neutral reason that hides the block", () => {
         expect(send(record("BLOCKED", BOB, ALICE))).toEqual({
            ok: false,
            reason: "REQUEST_UNAVAILABLE",
         });
      });
   });

   describe("re-request after DECLINED", () => {
      it("blocks the declined requester until the 7 day cooldown ends", () => {
         const declinedAt = daysAgo(3);
         const result = send(record("DECLINED", ALICE, BOB, declinedAt));

         expect(result).toEqual({
            ok: false,
            reason: "COOLDOWN_ACTIVE",
            availableAt: getCooldownEndsAt(declinedAt),
         });
      });

      it("is still blocked one millisecond before the cooldown ends", () => {
         const declinedAt = new Date(NOW.getTime() - 7 * DAY_MS + 1);
         const result = send(record("DECLINED", ALICE, BOB, declinedAt));

         expect(result).toMatchObject({ ok: false, reason: "COOLDOWN_ACTIVE" });
      });

      it("allows the request exactly when the cooldown ends", () => {
         const result = send(record("DECLINED", ALICE, BOB, daysAgo(7)));

         expect(result).toEqual({
            ok: true,
            outcome: "REQUEST_RESENT",
            mutation: {
               type: "UPDATE",
               senderId: ALICE,
               receiverId: BOB,
               status: "PENDING",
               declinedAt: null,
               reciprocalBlock: false,
               declinedRequesterId: null,
            },
         });
      });

      it("reuses the row and clears declinedAt after the cooldown", () => {
         const result = send(record("DECLINED", ALICE, BOB, daysAgo(30)));

         expect(result).toMatchObject({
            ok: true,
            mutation: { status: "PENDING", declinedAt: null },
         });
      });

      it("never applies the cooldown to the person who declined", () => {
         // Bob declined Alice's request one minute ago; Bob may ask Alice now.
         const declinedAt = new Date(NOW.getTime() - 60_000);
         const result = send(
            record("DECLINED", ALICE, BOB, declinedAt),
            BOB,
            ALICE
         );

         expect(result).toEqual({
            ok: true,
            outcome: "REQUEST_RESENT",
            mutation: {
               type: "UPDATE",
               senderId: BOB,
               receiverId: ALICE,
               status: "PENDING",
               declinedAt: null,
               reciprocalBlock: false,
               declinedRequesterId: null,
            },
         });
      });

      it("does not strand a legacy DECLINED row that has no timestamp", () => {
         expect(send(record("DECLINED", ALICE, BOB, null))).toMatchObject({
            ok: true,
            outcome: "REQUEST_RESENT",
         });
      });
   });
});

describe("pending request cap", () => {
   const send = (
      existing: FriendshipRecord | null,
      pendingOutgoingCount?: number,
      requesterId = ALICE,
      targetId = BOB
   ) =>
      decideSendRequest({
         requesterId,
         targetId,
         existing,
         now: NOW,
         pendingOutgoingCount,
      });

   it("caps outstanding requests at 25", () => {
      expect(MAX_PENDING_OUTGOING_REQUESTS).toBe(25);
   });

   it("allows a new request just below the cap", () => {
      expect(send(null, MAX_PENDING_OUTGOING_REQUESTS - 1)).toMatchObject({
         ok: true,
         outcome: "REQUEST_SENT",
      });
   });

   it("rejects a new request at or above the cap", () => {
      expect(send(null, MAX_PENDING_OUTGOING_REQUESTS)).toEqual({
         ok: false,
         reason: "TOO_MANY_PENDING",
      });
      expect(send(null, MAX_PENDING_OUTGOING_REQUESTS + 10)).toEqual({
         ok: false,
         reason: "TOO_MANY_PENDING",
      });
   });

   it("also rejects re-sending a declined request at the cap", () => {
      const declined = record("DECLINED", ALICE, BOB, daysAgo(30));
      expect(send(declined, MAX_PENDING_OUTGOING_REQUESTS)).toEqual({
         ok: false,
         reason: "TOO_MANY_PENDING",
      });
   });

   it("still reports the cooldown first when both apply", () => {
      const declined = record("DECLINED", ALICE, BOB, daysAgo(1));
      expect(send(declined, MAX_PENDING_OUTGOING_REQUESTS)).toMatchObject({
         ok: false,
         reason: "COOLDOWN_ACTIVE",
      });
   });

   it("does not block auto-accepting someone who asked first", () => {
      expect(
         send(
            record("PENDING", BOB, ALICE),
            MAX_PENDING_OUTGOING_REQUESTS,
            ALICE,
            BOB
         )
      ).toMatchObject({ ok: true, outcome: "AUTO_ACCEPTED" });
   });

   it("keeps reporting ALREADY_PENDING / ALREADY_FRIENDS at the cap", () => {
      expect(
         send(record("PENDING", ALICE, BOB), MAX_PENDING_OUTGOING_REQUESTS)
      ).toEqual({ ok: false, reason: "ALREADY_PENDING" });
      expect(send(record("ACCEPTED"), MAX_PENDING_OUTGOING_REQUESTS)).toEqual({
         ok: false,
         reason: "ALREADY_FRIENDS",
      });
   });

   it("treats an omitted count as zero", () => {
      expect(send(null, undefined)).toMatchObject({ ok: true });
   });
});

describe("decideAcceptRequest", () => {
   const accept = (existing: FriendshipRecord | null, actorId = BOB) =>
      decideAcceptRequest({ actorId, existing });

   it("lets the receiver accept a pending request", () => {
      expect(accept(record("PENDING", ALICE, BOB))).toEqual({
         ok: true,
         outcome: "ACCEPTED",
         mutation: {
            type: "UPDATE",
            senderId: ALICE,
            receiverId: BOB,
            status: "ACCEPTED",
            declinedAt: null,
            reciprocalBlock: false,
            declinedRequesterId: null,
         },
      });
   });

   it("rejects the sender and bystanders", () => {
      expect(accept(record("PENDING", ALICE, BOB), ALICE)).toEqual({
         ok: false,
         reason: "NOT_RECEIVER",
      });
      expect(accept(record("PENDING", ALICE, BOB), "user_eve")).toEqual({
         ok: false,
         reason: "NOT_RECEIVER",
      });
   });

   it("rejects missing rows, blank actors and non-pending states", () => {
      expect(accept(null)).toEqual({ ok: false, reason: "NOT_FOUND" });
      expect(accept(record("PENDING"), "")).toEqual({
         ok: false,
         reason: "INVALID_USER",
      });
      expect(accept(record("ACCEPTED"))).toEqual({
         ok: false,
         reason: "INVALID_STATE",
      });
      expect(accept(record("DECLINED"))).toEqual({
         ok: false,
         reason: "INVALID_STATE",
      });
   });

   it("reports NOT_FOUND for blocked pairs so a block is not revealed", () => {
      expect(accept(record("BLOCKED", ALICE, BOB))).toEqual({
         ok: false,
         reason: "NOT_FOUND",
      });
   });
});

describe("decideDeclineRequest", () => {
   const decline = (existing: FriendshipRecord | null, actorId = BOB) =>
      decideDeclineRequest({ actorId, existing, now: NOW });

   it("lets the receiver decline and stamps declinedAt", () => {
      expect(decline(record("PENDING", ALICE, BOB))).toEqual({
         ok: true,
         outcome: "DECLINED",
         mutation: {
            type: "UPDATE",
            senderId: ALICE,
            receiverId: BOB,
            status: "DECLINED",
            declinedAt: NOW,
            reciprocalBlock: false,
            declinedRequesterId: ALICE,
         },
      });
   });

   it("rejects the sender, missing rows, and non-pending states", () => {
      expect(decline(record("PENDING", ALICE, BOB), ALICE)).toEqual({
         ok: false,
         reason: "NOT_RECEIVER",
      });
      expect(decline(null)).toEqual({ ok: false, reason: "NOT_FOUND" });
      expect(decline(record("ACCEPTED"))).toEqual({
         ok: false,
         reason: "INVALID_STATE",
      });
      expect(decline(record("BLOCKED"))).toEqual({
         ok: false,
         reason: "NOT_FOUND",
      });
   });
});

describe("decideCancelRequest", () => {
   const cancel = (existing: FriendshipRecord | null, actorId = ALICE) =>
      decideCancelRequest({ actorId, existing });

   it("lets the sender withdraw a pending request (row deleted)", () => {
      expect(cancel(record("PENDING", ALICE, BOB))).toEqual({
         ok: true,
         outcome: "CANCELLED",
         mutation: { type: "DELETE" },
      });
   });

   it("rejects the receiver, missing rows, and non-pending states", () => {
      expect(cancel(record("PENDING", ALICE, BOB), BOB)).toEqual({
         ok: false,
         reason: "NOT_SENDER",
      });
      expect(cancel(null)).toEqual({ ok: false, reason: "NOT_FOUND" });
      expect(cancel(record("DECLINED"))).toEqual({
         ok: false,
         reason: "INVALID_STATE",
      });
      expect(cancel(record("BLOCKED"))).toEqual({
         ok: false,
         reason: "NOT_FOUND",
      });
   });
});

describe("decideUnfriend", () => {
   const unfriend = (existing: FriendshipRecord | null, actorId = ALICE) =>
      decideUnfriend({ actorId, existing });

   it("lets either friend remove the friendship", () => {
      const row = record("ACCEPTED", ALICE, BOB);
      const expected = {
         ok: true,
         outcome: "UNFRIENDED",
         mutation: { type: "DELETE" },
      };
      expect(unfriend(row, ALICE)).toEqual(expected);
      expect(unfriend(row, BOB)).toEqual(expected);
   });

   it("rejects outsiders, missing rows, and non-accepted states", () => {
      expect(unfriend(record("ACCEPTED"), "user_eve")).toEqual({
         ok: false,
         reason: "NOT_PARTICIPANT",
      });
      expect(unfriend(null)).toEqual({ ok: false, reason: "NOT_FOUND" });
      expect(unfriend(record("PENDING"))).toEqual({
         ok: false,
         reason: "INVALID_STATE",
      });
      expect(unfriend(record("BLOCKED"))).toEqual({
         ok: false,
         reason: "NOT_FOUND",
      });
   });
});

describe("decideBlock", () => {
   const block = (
      existing: FriendshipRecord | null,
      actorId = ALICE,
      targetId = BOB
   ) => decideBlock({ actorId, targetId, existing });

   it("rejects self-blocks and blank ids", () => {
      expect(block(null, ALICE, ALICE)).toEqual({
         ok: false,
         reason: "SELF_ACTION",
      });
      expect(block(null, "", BOB)).toEqual({
         ok: false,
         reason: "INVALID_USER",
      });
   });

   it("creates a BLOCKED row owned by the blocker when none exists", () => {
      expect(block(null)).toEqual({
         ok: true,
         outcome: "BLOCKED",
         mutation: {
            type: "CREATE",
            senderId: ALICE,
            receiverId: BOB,
            status: "BLOCKED",
         },
      });
   });

   it.each<[string, FriendshipRecord]>([
      ["a pending request they sent", record("PENDING", ALICE, BOB)],
      ["a pending request they received", record("PENDING", BOB, ALICE)],
      ["an accepted friendship", record("ACCEPTED", BOB, ALICE)],
   ])("rewrites %s so the actor becomes the blocker", (_label, existing) => {
      expect(block(existing)).toEqual({
         ok: true,
         outcome: "BLOCKED",
         mutation: {
            type: "UPDATE",
            senderId: ALICE,
            receiverId: BOB,
            status: "BLOCKED",
            declinedAt: null,
            reciprocalBlock: false,
            declinedRequesterId: null,
         },
      });
   });

   it("keeps the decline deadline when blocking a declined request", () => {
      // Bob's request was declined by Alice; Alice blocks Bob.
      const declinedAt = daysAgo(1);
      expect(block(record("DECLINED", BOB, ALICE, declinedAt))).toEqual({
         ok: true,
         outcome: "BLOCKED",
         mutation: {
            type: "UPDATE",
            senderId: ALICE,
            receiverId: BOB,
            status: "BLOCKED",
            declinedAt,
            reciprocalBlock: false,
            declinedRequesterId: BOB,
         },
      });
   });

   it("keeps the decline deadline when the declined requester blocks", () => {
      const declinedAt = daysAgo(1);
      expect(block(record("DECLINED", ALICE, BOB, declinedAt))).toMatchObject({
         ok: true,
         mutation: {
            senderId: ALICE,
            status: "BLOCKED",
            declinedAt,
            declinedRequesterId: ALICE,
         },
      });
   });

   it("reports ALREADY_BLOCKED when the actor already blocked the target", () => {
      expect(block(record("BLOCKED", ALICE, BOB))).toEqual({
         ok: false,
         reason: "ALREADY_BLOCKED",
      });
      expect(
         block(
            record("BLOCKED", BOB, ALICE, null, { reciprocalBlock: true }),
            ALICE
         )
      ).toEqual({ ok: false, reason: "ALREADY_BLOCKED" });
   });

   it("stores the second user's block instead of dropping it", () => {
      expect(block(record("BLOCKED", BOB, ALICE))).toEqual({
         ok: true,
         outcome: "BLOCKED",
         mutation: {
            type: "UPDATE",
            senderId: BOB,
            receiverId: ALICE,
            status: "BLOCKED",
            declinedAt: null,
            reciprocalBlock: true,
            declinedRequesterId: null,
         },
      });
   });
});

describe("decideUnblock", () => {
   const unblock = (
      existing: FriendshipRecord | null,
      actorId = ALICE,
      now = NOW
   ) => decideUnblock({ actorId, existing, now });

   it("lets only a blocker unblock (row deleted when nothing else applies)", () => {
      expect(unblock(record("BLOCKED", ALICE, BOB))).toEqual({
         ok: true,
         outcome: "UNBLOCKED",
         mutation: { type: "DELETE" },
      });
   });

   it("hides the block from the blocked user", () => {
      expect(unblock(record("BLOCKED", ALICE, BOB), BOB)).toEqual({
         ok: false,
         reason: "NOT_BLOCKED",
      });
   });

   it("rejects non-blocked rows, missing rows and blank actors", () => {
      expect(unblock(null)).toEqual({ ok: false, reason: "NOT_BLOCKED" });
      expect(unblock(record("ACCEPTED"))).toEqual({
         ok: false,
         reason: "NOT_BLOCKED",
      });
      expect(unblock(record("BLOCKED"), "")).toEqual({
         ok: false,
         reason: "INVALID_USER",
      });
   });

   describe("when both users blocked each other", () => {
      const mutual = record("BLOCKED", ALICE, BOB, null, {
         reciprocalBlock: true,
      });

      it("the first blocker's unblock leaves only the other user's block", () => {
         expect(unblock(mutual, ALICE)).toEqual({
            ok: true,
            outcome: "UNBLOCKED",
            mutation: {
               type: "UPDATE",
               senderId: BOB,
               receiverId: ALICE,
               status: "BLOCKED",
               declinedAt: null,
               reciprocalBlock: false,
               declinedRequesterId: null,
            },
         });
      });

      it("the second blocker's unblock leaves only the first user's block", () => {
         expect(unblock(mutual, BOB)).toEqual({
            ok: true,
            outcome: "UNBLOCKED",
            mutation: {
               type: "UPDATE",
               senderId: ALICE,
               receiverId: BOB,
               status: "BLOCKED",
               declinedAt: null,
               reciprocalBlock: false,
               declinedRequesterId: null,
            },
         });
      });

      it("keeps both users restricted until each has unblocked", () => {
         const afterAlice = applyDecision(mutual, unblock(mutual, ALICE));
         expect(afterAlice).not.toBeNull();
         // Alice no longer blocks Bob, but Bob still blocks Alice.
         expect(unblock(afterAlice, ALICE)).toEqual({
            ok: false,
            reason: "NOT_BLOCKED",
         });
         expect(
            decideSendRequest({
               requesterId: ALICE,
               targetId: BOB,
               existing: afterAlice,
               now: NOW,
            })
         ).toEqual({ ok: false, reason: "REQUEST_UNAVAILABLE" });
         expect(
            decideSendRequest({
               requesterId: BOB,
               targetId: ALICE,
               existing: afterAlice,
               now: NOW,
            })
         ).toEqual({ ok: false, reason: "BLOCKED_BY_YOU" });
         expect(applyDecision(afterAlice, unblock(afterAlice, BOB))).toBeNull();
      });
   });

   describe("with a running decline cooldown", () => {
      it("returns the row to DECLINED for the declined requester", () => {
         // Bob's request was declined; Alice blocked Bob a day later.
         const declinedAt = daysAgo(2);
         const blocked = record("BLOCKED", ALICE, BOB, declinedAt, {
            declinedRequesterId: BOB,
         });
         expect(unblock(blocked, ALICE)).toEqual({
            ok: true,
            outcome: "UNBLOCKED",
            mutation: {
               type: "UPDATE",
               senderId: BOB,
               receiverId: ALICE,
               status: "DECLINED",
               declinedAt,
               reciprocalBlock: false,
               declinedRequesterId: BOB,
            },
         });
      });

      it("deletes the row once the cooldown has passed", () => {
         const blocked = record("BLOCKED", ALICE, BOB, daysAgo(7), {
            declinedRequesterId: BOB,
         });
         expect(unblock(blocked, ALICE)).toMatchObject({
            ok: true,
            mutation: { type: "DELETE" },
         });
      });
   });
});

describe("decline cooldown across block and unblock", () => {
   const send = (
      requesterId: string,
      targetId: string,
      existing: FriendshipRecord | null,
      now = NOW
   ) => decideSendRequest({ requesterId, targetId, existing, now });

   it("cannot be skipped by blocking and unblocking the decliner", () => {
      // Bob declines Alice's request.
      let row = applyDecision(
         null,
         decideSendRequest({
            requesterId: ALICE,
            targetId: BOB,
            existing: null,
            now: NOW,
         })
      );
      row = applyDecision(
         row,
         decideDeclineRequest({ actorId: BOB, existing: row, now: NOW })
      );
      expect(send(ALICE, BOB, row)).toMatchObject({
         ok: false,
         reason: "COOLDOWN_ACTIVE",
      });

      // Alice blocks Bob, then unblocks him a minute later.
      row = applyDecision(
         row,
         decideBlock({ actorId: ALICE, targetId: BOB, existing: row })
      );
      const later = new Date(NOW.getTime() + 60 * 1000);
      row = applyDecision(
         row,
         decideUnblock({ actorId: ALICE, existing: row, now: later })
      );

      expect(row).not.toBeNull();
      expect(send(ALICE, BOB, row, later)).toMatchObject({
         ok: false,
         reason: "COOLDOWN_ACTIVE",
         availableAt: getCooldownEndsAt(NOW),
      });
   });

   it("still binds the requester when the decliner blocks and unblocks", () => {
      let row: FriendshipRecord | null = record("DECLINED", ALICE, BOB, NOW, {
         declinedRequesterId: ALICE,
      });
      row = applyDecision(
         row,
         decideBlock({ actorId: BOB, targetId: ALICE, existing: row })
      );
      row = applyDecision(
         row,
         decideUnblock({ actorId: BOB, existing: row, now: NOW })
      );
      expect(send(ALICE, BOB, row)).toMatchObject({
         ok: false,
         reason: "COOLDOWN_ACTIVE",
      });
   });

   it("lets the decliner ask right away, and the requester after expiry", () => {
      let row: FriendshipRecord | null = record("DECLINED", ALICE, BOB, NOW, {
         declinedRequesterId: ALICE,
      });
      row = applyDecision(
         row,
         decideBlock({ actorId: ALICE, targetId: BOB, existing: row })
      );
      row = applyDecision(
         row,
         decideUnblock({ actorId: ALICE, existing: row, now: NOW })
      );

      expect(send(BOB, ALICE, row)).toMatchObject({
         ok: true,
         outcome: "REQUEST_RESENT",
      });
      expect(
         send(ALICE, BOB, row, new Date(NOW.getTime() + 7 * DAY_MS))
      ).toMatchObject({ ok: true, outcome: "REQUEST_RESENT" });
   });

   it("is cleared by a resend, so the next decline starts a fresh wait", () => {
      const row = record("DECLINED", ALICE, BOB, NOW, {
         declinedRequesterId: ALICE,
      });
      const resent = applyDecision(row, send(BOB, ALICE, row));
      expect(resent).toMatchObject({
         status: "PENDING",
         senderId: BOB,
         declinedAt: null,
         declinedRequesterId: null,
      });
   });
});

describe("full lifecycle", () => {
   it("block -> unblock -> request starts from a clean slate", () => {
      const blocked = decideBlock({
         actorId: ALICE,
         targetId: BOB,
         existing: record("ACCEPTED", BOB, ALICE),
      });
      expect(blocked).toMatchObject({ ok: true, outcome: "BLOCKED" });

      const unblocked = decideUnblock({
         actorId: ALICE,
         existing: record("BLOCKED", ALICE, BOB),
         now: NOW,
      });
      expect(unblocked).toMatchObject({
         ok: true,
         mutation: { type: "DELETE" },
      });

      const requested = decideSendRequest({
         requesterId: BOB,
         targetId: ALICE,
         existing: null,
         now: NOW,
      });
      expect(requested).toMatchObject({ ok: true, outcome: "REQUEST_SENT" });
   });

   it("decline -> cooldown -> resend flips back to PENDING", () => {
      const declined = decideDeclineRequest({
         actorId: BOB,
         existing: record("PENDING", ALICE, BOB),
         now: NOW,
      });
      expect(declined).toMatchObject({
         ok: true,
         mutation: { status: "DECLINED", declinedAt: NOW },
      });

      const row = record("DECLINED", ALICE, BOB, NOW);
      const tooSoon = decideSendRequest({
         requesterId: ALICE,
         targetId: BOB,
         existing: row,
         now: new Date(NOW.getTime() + 6 * DAY_MS),
      });
      expect(tooSoon).toMatchObject({ ok: false, reason: "COOLDOWN_ACTIVE" });

      const later = decideSendRequest({
         requesterId: ALICE,
         targetId: BOB,
         existing: row,
         now: new Date(NOW.getTime() + 7 * DAY_MS),
      });
      expect(later).toMatchObject({ ok: true, outcome: "REQUEST_RESENT" });
   });
});

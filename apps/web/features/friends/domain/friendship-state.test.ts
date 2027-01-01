import { describe, expect, it } from "vitest";
import { getCooldownEndsAt } from "./friendship";
import { getRelationshipState } from "./friendship-state";
import type { FriendshipRecord, FriendshipStatus } from "./friendship.types";

const ALICE = "user_alice";
const BOB = "user_bob";
const NOW = new Date("2026-12-16T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function record(
   status: FriendshipStatus,
   senderId = ALICE,
   receiverId = BOB,
   declinedAt: Date | null = null
): FriendshipRecord {
   return { senderId, receiverId, status, declinedAt };
}

const stateFor = (existing: FriendshipRecord | null, viewerId = ALICE) =>
   getRelationshipState({
      viewerId,
      targetId: viewerId === ALICE ? BOB : ALICE,
      existing,
      now: NOW,
   });

describe("getRelationshipState", () => {
   it("reports SELF when viewing yourself", () => {
      expect(
         getRelationshipState({
            viewerId: ALICE,
            targetId: ALICE,
            existing: null,
            now: NOW,
         })
      ).toEqual({ state: "SELF" });
   });

   it("reports NONE when there is no row", () => {
      expect(stateFor(null)).toEqual({ state: "NONE" });
   });

   it("reports FRIENDS from either side", () => {
      const row = record("ACCEPTED", ALICE, BOB);
      expect(stateFor(row, ALICE)).toEqual({ state: "FRIENDS" });
      expect(stateFor(row, BOB)).toEqual({ state: "FRIENDS" });
   });

   it("tells sender and receiver of a pending request apart", () => {
      const row = record("PENDING", ALICE, BOB);
      expect(stateFor(row, ALICE)).toEqual({ state: "REQUEST_SENT" });
      expect(stateFor(row, BOB)).toEqual({ state: "REQUEST_RECEIVED" });
   });

   it("shows the blocker BLOCKED_BY_ME but hides the block from the blocked", () => {
      const row = record("BLOCKED", ALICE, BOB);
      expect(stateFor(row, ALICE)).toEqual({ state: "BLOCKED_BY_ME" });
      expect(stateFor(row, BOB)).toEqual({ state: "NONE" });
   });

   describe("declined requests", () => {
      it("shows the declined requester a cooldown with its end time", () => {
         const declinedAt = new Date(NOW.getTime() - 2 * DAY_MS);
         expect(
            stateFor(record("DECLINED", ALICE, BOB, declinedAt), ALICE)
         ).toEqual({
            state: "COOLDOWN",
            availableAt: getCooldownEndsAt(declinedAt),
         });
      });

      it("returns to NONE once the cooldown has passed", () => {
         const declinedAt = new Date(NOW.getTime() - 7 * DAY_MS);
         expect(
            stateFor(record("DECLINED", ALICE, BOB, declinedAt), ALICE)
         ).toEqual({
            state: "NONE",
         });
      });

      it("never shows the decliner a cooldown", () => {
         expect(stateFor(record("DECLINED", ALICE, BOB, NOW), BOB)).toEqual({
            state: "NONE",
         });
      });

      it("treats a legacy DECLINED row without a timestamp as NONE", () => {
         expect(stateFor(record("DECLINED", ALICE, BOB, null), ALICE)).toEqual({
            state: "NONE",
         });
      });
   });

   describe("reciprocal blocks", () => {
      const mutual: FriendshipRecord = {
         ...record("BLOCKED", ALICE, BOB),
         reciprocalBlock: true,
      };

      it("shows BLOCKED_BY_ME to both users who blocked", () => {
         expect(stateFor(mutual, ALICE)).toEqual({ state: "BLOCKED_BY_ME" });
         expect(stateFor(mutual, BOB)).toEqual({ state: "BLOCKED_BY_ME" });
      });

      it("still hides a one-sided block from the blocked user", () => {
         expect(stateFor(record("BLOCKED", ALICE, BOB), BOB)).toEqual({
            state: "NONE",
         });
      });
   });

   describe("cooldown kept through a block", () => {
      it("binds the declined requester stored on the row, not the sender", () => {
         // Bob's declined request, row now owned by Alice after Alice's unblock path.
         const row: FriendshipRecord = {
            ...record("DECLINED", ALICE, BOB, NOW),
            declinedRequesterId: BOB,
         };
         expect(stateFor(row, BOB)).toEqual({
            state: "COOLDOWN",
            availableAt: getCooldownEndsAt(NOW),
         });
         expect(stateFor(row, ALICE)).toEqual({ state: "NONE" });
      });
   });
});

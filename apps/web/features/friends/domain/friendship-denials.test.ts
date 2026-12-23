import { describe, expect, it } from "vitest";
import { describeFriendshipDenial } from "./friendship-denials";
import type { FriendshipDenialReason } from "./friendship.types";

const ALL_REASONS: FriendshipDenialReason[] = [
   "INVALID_USER",
   "SELF_ACTION",
   "NOT_FOUND",
   "INVALID_STATE",
   "NOT_RECEIVER",
   "NOT_SENDER",
   "NOT_PARTICIPANT",
   "ALREADY_PENDING",
   "ALREADY_FRIENDS",
   "ALREADY_BLOCKED",
   "BLOCKED_BY_YOU",
   "REQUEST_UNAVAILABLE",
   "COOLDOWN_ACTIVE",
   "TOO_MANY_PENDING",
   "NOT_BLOCKED",
];

describe("describeFriendshipDenial", () => {
   it.each(ALL_REASONS)(
      "%s has a code equal to its reason and a message",
      (reason) => {
         const result = describeFriendshipDenial(reason);
         expect(result.code).toBe(reason);
         expect(result.message.length).toBeGreaterThan(5);
      }
   );

   it("never mentions blocking to the person who was blocked", () => {
      const { message } = describeFriendshipDenial("REQUEST_UNAVAILABLE");
      expect(message.toLowerCase()).not.toContain("block");
   });

   it("tells the blocker how to proceed", () => {
      expect(describeFriendshipDenial("BLOCKED_BY_YOU").message).toMatch(
         /unblock/i
      );
   });

   describe("cooldown wording", () => {
      const now = new Date("2026-12-16T12:00:00.000Z");
      const inMs = (ms: number) => new Date(now.getTime() + ms);
      const DAY = 24 * 60 * 60 * 1000;

      it("rounds partial days up and uses the plural", () => {
         expect(
            describeFriendshipDenial("COOLDOWN_ACTIVE", {
               availableAt: inMs(4.2 * DAY),
               now,
            }).message
         ).toBe("You can send this person another request in 5 days.");
      });

      it("uses the singular for one day and never says 0 days", () => {
         const one = describeFriendshipDenial("COOLDOWN_ACTIVE", {
            availableAt: inMs(DAY),
            now,
         }).message;
         const almostDone = describeFriendshipDenial("COOLDOWN_ACTIVE", {
            availableAt: inMs(1000),
            now,
         }).message;

         expect(one).toBe("You can send this person another request in 1 day.");
         expect(almostDone).toBe(one);
      });

      it("falls back to a generic message without timing info", () => {
         expect(describeFriendshipDenial("COOLDOWN_ACTIVE").message).toMatch(
            /wait/i
         );
      });
   });
});

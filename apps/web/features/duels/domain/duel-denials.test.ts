import { describe, expect, it } from "vitest";
import type { DuelDenialReason } from "./duel-invite";
import { describeDuelDenial } from "./duel-denials";

const ALL_REASONS: DuelDenialReason[] = [
   "INVALID_USER",
   "SELF_DUEL",
   "NOT_FRIENDS",
   "INVITE_ALREADY_PENDING",
   "TOO_MANY_PENDING",
   "COOLDOWN_ACTIVE",
   "NOT_FOUND",
   "NOT_OPPONENT",
   "NOT_CHALLENGER",
   "INVALID_STATE",
   "EXPIRED",
   "PARTICIPANT_BUSY",
];

describe("describeDuelDenial", () => {
   it.each(ALL_REASONS)(
      "%s has a code equal to its reason and a readable message",
      (reason) => {
         const result = describeDuelDenial(reason);
         expect(result.code).toBe(reason);
         expect(result.message.length).toBeGreaterThan(10);
      }
   );

   it("never says which duelist is busy", () => {
      const { message } = describeDuelDenial("PARTICIPANT_BUSY");

      expect(message).toMatch(/you or your opponent/i);
   });

   describe("cooldown wording", () => {
      const now = new Date("2026-12-20T12:00:00.000Z");
      const HOUR = 3600 * 1000;

      it("rounds partial hours up and uses the plural", () => {
         expect(
            describeDuelDenial("COOLDOWN_ACTIVE", {
               availableAt: new Date(now.getTime() + 2.2 * HOUR),
               now,
            }).message
         ).toBe(
            "Your last invite to them was closed recently. You can invite them again in 3 hours."
         );
      });

      it("uses the singular for one hour and never says 0 hours", () => {
         const one = describeDuelDenial("COOLDOWN_ACTIVE", {
            availableAt: new Date(now.getTime() + HOUR),
            now,
         }).message;
         const almost = describeDuelDenial("COOLDOWN_ACTIVE", {
            availableAt: new Date(now.getTime() + 1000),
            now,
         }).message;

         expect(one).toContain("in 1 hour.");
         expect(almost).toBe(one);
      });

      it("never says 0 hours, even if the cooldown end is not in the future", () => {
         for (const availableAt of [now, new Date(now.getTime() - 5 * HOUR)]) {
            expect(
               describeDuelDenial("COOLDOWN_ACTIVE", { availableAt, now })
                  .message
            ).toContain("in 1 hour.");
         }
      });

      it("falls back to a generic message without timing info", () => {
         expect(describeDuelDenial("COOLDOWN_ACTIVE").message).toMatch(/wait/i);
      });
   });
});

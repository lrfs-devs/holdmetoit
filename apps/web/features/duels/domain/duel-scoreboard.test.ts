import { afterEach, describe, expect, it, vi } from "vitest";
import { formatLeadMarginDelta } from "@/features/leaderboard/domain/leaderboard";
import { buildDuelScoreboard } from "./duel-scoreboard";
import { evaluateDuelOutcome } from "./duel-outcome";
import { DuelRuleError } from "./duel.types";

const H = 3600;
const START = new Date("2026-12-20T00:00:00.000Z");
const END = new Date("2026-12-27T00:00:00.000Z"); // exactly 7 days

const side = (
   id: string,
   scoredSeconds: number,
   targetSeconds = 5 * H,
   extra: { hasForfeited?: boolean } = {}
) => ({
   participantId: `p_${id}`,
   userId: `u_${id}`,
   scoredSeconds,
   targetSeconds,
   ...extra,
});

const build = (
   a: ReturnType<typeof side>,
   b: ReturnType<typeof side>,
   now: Date
) => buildDuelScoreboard({ startAt: START, endAt: END, now, a, b });

describe("buildDuelScoreboard", () => {
   afterEach(() => {
      vi.useRealTimers();
   });

   describe("lead margin", () => {
      const now = new Date("2026-12-23T12:00:00.000Z");

      it("shows who leads and by how much", () => {
         const board = build(side("a", 10 * H), side("b", 8 * H), now);

         expect(board.leader).toBe("a");
         expect(board.marginSeconds).toBe(2 * H);
         expect(board.marginLabel).toBe(formatLeadMarginDelta(2 * H));
         expect(board.marginLabel).toContain("ahead");
         expect(board.sides[0].isLeading).toBe(true);
         expect(board.sides[1].isLeading).toBe(false);
      });

      it("reports B as the leader when B is ahead", () => {
         const board = build(side("a", 3 * H), side("b", 4 * H), now);

         expect(board.leader).toBe("b");
         expect(board.sides[1].isLeading).toBe(true);
      });

      it("reports a tie", () => {
         const board = build(side("a", 3 * H), side("b", 3 * H), now);

         expect(board.leader).toBe("tie");
         expect(board.marginSeconds).toBe(0);
         expect(board.marginLabel).toBe("Tied");
         expect(board.sides.map((s) => s.isLeading)).toEqual([false, false]);
      });

      it("splits share between the two sides and sums to 100", () => {
         const board = build(side("a", 10 * H), side("b", 8 * H), now);

         expect(board.sides[0].sharePercent).toBe(55.6);
         expect(board.sides[1].sharePercent).toBe(44.4);
         expect(board.sides[0].sharePercent + board.sides[1].sharePercent).toBe(
            100
         );
      });

      it("shows 0% each before anyone has logged", () => {
         const board = build(side("a", 0), side("b", 0), now);

         expect(board.sides.map((s) => s.sharePercent)).toEqual([0, 0]);
      });
   });

   describe("catch-up deficit (Law L3)", () => {
      // 2026-12-23T12:00Z -> 3.5 days left -> ceil -> 4 days remaining
      const now = new Date("2026-12-23T12:00:00.000Z");

      it("computes each side's remaining deficit and required daily pace", () => {
         const board = build(
            side("a", 2 * H, 5 * H),
            side("b", 5 * H, 5 * H),
            now
         );

         expect(board.daysRemaining).toBe(4);
         expect(board.sides[0].deficitSeconds).toBe(3 * H);
         expect(board.sides[0].requiredDailyPaceSeconds).toBe(
            Math.ceil((3 * H) / 4)
         );
         expect(board.sides[1].deficitSeconds).toBe(0);
         expect(board.sides[1].requiredDailyPaceSeconds).toBe(0);
      });

      it("never reports a negative deficit once the target is beaten", () => {
         const board = build(
            side("a", 9 * H, 5 * H),
            side("b", 1 * H, 5 * H),
            now
         );

         expect(board.sides[0].deficitSeconds).toBe(0);
         expect(board.sides[0].requiredDailyPaceSeconds).toBe(0);
      });

      it("rounds the pace up so the target is always reachable", () => {
         const board = build(side("a", 5 * H - 1, 5 * H), side("b", 0), now);

         expect(board.sides[0].deficitSeconds).toBe(1);
         expect(board.sides[0].requiredDailyPaceSeconds).toBe(1);
      });

      it("gives the trailing side the gap and the pace to close it", () => {
         const board = build(side("a", 10 * H), side("b", 8 * H), now);

         expect(board.sides[1].gapToLeadSeconds).toBe(2 * H);
         expect(board.sides[1].closeGapDailyPaceSeconds).toBe(
            Math.ceil((2 * H) / 4)
         );
         expect(board.sides[0].gapToLeadSeconds).toBe(0);
         expect(board.sides[0].closeGapDailyPaceSeconds).toBeNull();
      });

      it("has no gap for either side when tied", () => {
         const board = build(side("a", 3 * H), side("b", 3 * H), now);

         for (const s of board.sides) {
            expect(s.gapToLeadSeconds).toBe(0);
            expect(s.closeGapDailyPaceSeconds).toBeNull();
         }
      });
   });

   describe("lifecycle", () => {
      it("before the start: UPCOMING, using the full duel length as the days", () => {
         const board = build(
            side("a", 0, 7 * H),
            side("b", 0, 7 * H),
            new Date("2026-12-19T00:00:00.000Z")
         );

         expect(board.status).toBe("UPCOMING");
         expect(board.daysRemaining).toBe(7);
         expect(board.sides[0].requiredDailyPaceSeconds).toBe(H);
      });

      it("on the first instant it is ACTIVE with all days remaining", () => {
         const board = build(side("a", 0), side("b", 0), START);

         expect(board.status).toBe("ACTIVE");
         expect(board.daysRemaining).toBe(7);
      });

      it("in the final hours the pace is over one day, never zero or infinite", () => {
         const board = build(
            side("a", 0, 5 * H),
            side("b", 0, 5 * H),
            new Date("2026-12-26T23:00:00.000Z")
         );

         expect(board.status).toBe("ACTIVE");
         expect(board.daysRemaining).toBe(1);
         expect(board.secondsRemaining).toBe(H);
         expect(board.sides[0].requiredDailyPaceSeconds).toBe(5 * H);
      });

      it.each([
         ["exactly at the end", END],
         ["after the end", new Date("2026-12-30T00:00:00.000Z")],
      ])("%s: COMPLETED with no pace left to show", (_label, now) => {
         const board = build(side("a", 2 * H), side("b", 1 * H), now);

         expect(board.status).toBe("COMPLETED");
         expect(board.daysRemaining).toBe(0);
         expect(board.secondsRemaining).toBe(0);
         for (const s of board.sides) {
            expect(s.requiredDailyPaceSeconds).toBeNull();
            expect(s.closeGapDailyPaceSeconds).toBeNull();
         }
         // The margin and deficits stay available as the final result.
         expect(board.marginSeconds).toBe(H);
         expect(board.sides[0].deficitSeconds).toBe(3 * H);
      });

      it("uses the current time when no `now` is given", () => {
         vi.useFakeTimers();
         vi.setSystemTime(new Date("2026-12-23T12:00:00.000Z"));

         const board = buildDuelScoreboard({
            startAt: START,
            endAt: END,
            a: side("a", 0),
            b: side("b", 0),
         });

         expect(board.status).toBe("ACTIVE");
         expect(board.daysRemaining).toBe(4);
      });

      it("accepts ISO strings for the dates", () => {
         const board = buildDuelScoreboard({
            startAt: START.toISOString(),
            endAt: END.toISOString(),
            now: new Date("2026-12-23T12:00:00.000Z"),
            a: side("a", 0),
            b: side("b", 0),
         });

         expect(board.daysRemaining).toBe(4);
      });
   });

   describe("target progress and forfeits", () => {
      const now = new Date("2026-12-23T12:00:00.000Z");

      it("reports progress toward the target, capped at 100", () => {
         const board = build(
            side("a", 2 * H, 5 * H),
            side("b", 9 * H, 5 * H),
            now
         );

         expect(board.sides[0].targetProgressPercent).toBe(40);
         expect(board.sides[1].targetProgressPercent).toBe(100);
      });

      it("treats a zero target as complete", () => {
         const board = build(side("a", 0, 0), side("b", 0, 0), now);

         expect(board.sides[0].targetProgressPercent).toBe(100);
         expect(board.sides[0].deficitSeconds).toBe(0);
      });

      it("passes the forfeit flag through without changing the numbers", () => {
         const board = build(
            side("a", 4 * H),
            side("b", 6 * H, 5 * H, { hasForfeited: true }),
            now
         );

         expect(board.sides.map((s) => s.hasForfeited)).toEqual([false, true]);
         expect(board.leader).toBe("b");
      });
   });

   describe("validation", () => {
      const now = new Date("2026-12-23T12:00:00.000Z");

      it("rejects a duel that ends before or when it starts", () => {
         for (const [startAt, endAt] of [
            [END, START],
            [START, START],
         ]) {
            expect(() =>
               buildDuelScoreboard({
                  startAt,
                  endAt,
                  now,
                  a: side("a", 0),
                  b: side("b", 0),
               })
            ).toThrowError(DuelRuleError);
         }
      });

      it("rejects unparseable dates", () => {
         expect(() =>
            buildDuelScoreboard({
               startAt: "not-a-date",
               endAt: END,
               now,
               a: side("a", 0),
               b: side("b", 0),
            })
         ).toThrowError(DuelRuleError);
      });

      it.each([
         ["negative", -1],
         ["fractional", 0.5],
         ["NaN", Number.NaN],
      ])("rejects %s scored seconds", (_label, value) => {
         expect(() => build(side("a", value), side("b", 0), now)).toThrowError(
            expect.objectContaining({ code: "INVALID_SECONDS" })
         );
      });

      it("rejects a negative target", () => {
         expect(() => build(side("a", 0, -1), side("b", 0), now)).toThrowError(
            DuelRuleError
         );
      });
   });

   describe("agrees with the final result", () => {
      it("shows the same margin and leader the duel will be settled on", () => {
         const now = new Date("2026-12-27T00:00:00.000Z");
         const a = side("a", 9 * H, 5 * H);
         const b = side("b", 6 * H, 5 * H);

         const board = build(a, b, now);
         const outcome = evaluateDuelOutcome(a, b);

         expect(board.marginSeconds).toBe(outcome.marginSeconds);
         expect(board.leader).toBe("a");
         expect(outcome.winnerParticipantId).toBe(a.participantId);
         expect(board.sides[0].deficitSeconds).toBe(
            outcome.sides[0].hoursDeficitSeconds
         );
         expect(board.sides[1].deficitSeconds).toBe(
            outcome.sides[1].hoursDeficitSeconds
         );
      });
   });
});

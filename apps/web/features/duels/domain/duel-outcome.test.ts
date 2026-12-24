import { describe, expect, it } from "vitest";
import {
   evaluateLockOutcome,
   resolveWinningTeamIds,
} from "@/features/accountability/domain/punishment";
import { evaluateDuelOutcome } from "./duel-outcome";
import { DuelRuleError, type DuelParticipantInput } from "./duel.types";

const H = 3600;

function duelist(
   id: string,
   overrides: Partial<DuelParticipantInput> = {}
): DuelParticipantInput {
   return {
      participantId: `p_${id}`,
      userId: `u_${id}`,
      scoredSeconds: 0,
      targetSeconds: 5 * H,
      ...overrides,
   };
}

describe("evaluateDuelOutcome", () => {
   describe("decisive win", () => {
      it("saves the winner and punishes the loser for losing", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { scoredSeconds: 10 * H }),
            duelist("b", { scoredSeconds: 8 * H })
         );

         expect(outcome.verdict).toBe("WIN");
         expect(outcome.winnerParticipantId).toBe("p_a");
         expect(outcome.marginSeconds).toBe(2 * H);
         expect(outcome.sides[0]).toMatchObject({
            result: "WIN",
            isPunished: false,
            reasons: [],
         });
         expect(outcome.sides[1]).toMatchObject({
            result: "LOSS",
            isPunished: true,
            reasons: ["losing_team"],
         });
      });

      it("works when B wins", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { scoredSeconds: 6 * H }),
            duelist("b", { scoredSeconds: 7 * H })
         );

         expect(outcome.verdict).toBe("WIN");
         expect(outcome.winnerParticipantId).toBe("p_b");
         expect(outcome.sides[0].isPunished).toBe(true);
         expect(outcome.sides[1].isPunished).toBe(false);
      });

      it("punishes the loser for everything they missed, not only the loss", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { scoredSeconds: 9 * H }),
            duelist("b", {
               scoredSeconds: 3 * H,
               weeklyTasks: [{ status: "PENDING" }],
            })
         );

         expect(outcome.sides[1].reasons).toEqual([
            "hours_deficit",
            "incomplete_weekly_tasks",
            "losing_team",
         ]);
         expect(outcome.sides[1].hoursDeficitSeconds).toBe(2 * H);
      });
   });

   describe("dual failure", () => {
      it("is a dual failure when the winner also missed their own target", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { scoredSeconds: 4 * H }),
            duelist("b", { scoredSeconds: 3 * H })
         );

         expect(outcome.verdict).toBe("DUAL_FAILURE");
         expect(outcome.winnerParticipantId).toBeNull();
         expect(outcome.sides[0]).toMatchObject({
            isPunished: true,
            result: "LOSS",
            reasons: ["hours_deficit"],
         });
         expect(outcome.sides[1]).toMatchObject({
            isPunished: true,
            result: "LOSS",
            reasons: ["hours_deficit", "losing_team"],
         });
      });

      it("is a dual failure when the winner skipped a weekly task", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", {
               scoredSeconds: 8 * H,
               weeklyTasks: [{ status: "COMPLETED" }, { status: "PENDING" }],
            }),
            duelist("b", { scoredSeconds: 6 * H })
         );

         expect(outcome.verdict).toBe("DUAL_FAILURE");
         expect(outcome.sides[0].reasons).toEqual(["incomplete_weekly_tasks"]);
      });

      it("is a dual failure when both did nothing against real targets", () => {
         const outcome = evaluateDuelOutcome(duelist("a"), duelist("b"));

         expect(outcome.verdict).toBe("DUAL_FAILURE");
         expect(outcome.sides.every((side) => side.isPunished)).toBe(true);
      });
   });

   describe("draw", () => {
      it("is a draw when both are level and both hit their targets", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { scoredSeconds: 6 * H }),
            duelist("b", { scoredSeconds: 6 * H })
         );

         expect(outcome.verdict).toBe("DRAW");
         expect(outcome.winnerParticipantId).toBeNull();
         expect(outcome.marginSeconds).toBe(0);
         expect(outcome.sides.map((side) => side.result)).toEqual([
            "DRAW",
            "DRAW",
         ]);
         expect(outcome.sides.some((side) => side.isPunished)).toBe(false);
      });

      it("is still a draw when only one side missed their own target", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { scoredSeconds: 5 * H, targetSeconds: 5 * H }),
            duelist("b", { scoredSeconds: 5 * H, targetSeconds: 6 * H })
         );

         expect(outcome.verdict).toBe("DRAW");
         expect(outcome.sides[0].isPunished).toBe(false);
         expect(outcome.sides[1]).toMatchObject({
            isPunished: true,
            reasons: ["hours_deficit"],
         });
      });

      it("a zero-target level duel is a draw and punishes nobody", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { targetSeconds: 0 }),
            duelist("b", { targetSeconds: 0 })
         );

         expect(outcome.verdict).toBe("DRAW");
         expect(outcome.sides.some((side) => side.isPunished)).toBe(false);
      });
   });

   describe("forfeit", () => {
      it("always loses, even when the forfeiter was ahead on hours", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { scoredSeconds: 6 * H }),
            duelist("b", { scoredSeconds: 20 * H, hasForfeited: true })
         );

         expect(outcome.verdict).toBe("FORFEIT");
         expect(outcome.winnerParticipantId).toBe("p_a");
         expect(outcome.sides[1]).toMatchObject({
            result: "LOSS",
            isPunished: true,
            reasons: ["forfeited"],
            hasForfeited: true,
         });
         expect(outcome.sides[0]).toMatchObject({
            result: "WIN",
            isPunished: false,
         });
      });

      it("the opponent is still held to their own hours target", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { scoredSeconds: 2 * H }),
            duelist("b", { scoredSeconds: 1 * H, hasForfeited: true })
         );

         expect(outcome.verdict).toBe("DUAL_FAILURE");
         expect(outcome.winnerParticipantId).toBeNull();
         expect(outcome.sides[0].reasons).toEqual(["hours_deficit"]);
      });

      it("the opponent is still held to their weekly tasks", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", {
               scoredSeconds: 6 * H,
               weeklyTasks: [{ status: "PENDING" }],
            }),
            duelist("b", { hasForfeited: true })
         );

         expect(outcome.verdict).toBe("DUAL_FAILURE");
      });

      it("forfeiting at zero hours against a zero-hour opponent still loses", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { targetSeconds: 0 }),
            duelist("b", { targetSeconds: 0, hasForfeited: true })
         );

         expect(outcome.verdict).toBe("FORFEIT");
         expect(outcome.winnerParticipantId).toBe("p_a");
      });

      it("works symmetrically when A forfeits", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { scoredSeconds: 9 * H, hasForfeited: true }),
            duelist("b", { scoredSeconds: 6 * H })
         );

         expect(outcome.verdict).toBe("FORFEIT");
         expect(outcome.winnerParticipantId).toBe("p_b");
         expect(outcome.sides[0].isPunished).toBe(true);
         expect(outcome.sides[1].isPunished).toBe(false);
      });

      it("both forfeiting is a dual failure with no winner", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { hasForfeited: true }),
            duelist("b", { hasForfeited: true })
         );

         expect(outcome.verdict).toBe("DUAL_FAILURE");
         expect(outcome.winnerParticipantId).toBeNull();
         expect(outcome.sides.map((side) => side.reasons)).toEqual([
            ["forfeited"],
            ["forfeited"],
         ]);
      });
   });

   describe("forfeit edge cases", () => {
      it("two excused forfeits is not a forfeit win: nobody is punished", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { hasForfeited: true, isExcused: true }),
            duelist("b", { hasForfeited: true, isExcused: true })
         );

         expect(outcome.verdict).toBe("DRAW");
         expect(outcome.winnerParticipantId).toBeNull();
         expect(outcome.sides.some((side) => side.isPunished)).toBe(false);
      });

      it("a forfeit win needs exactly one forfeiter, not at least one", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", {
               scoredSeconds: 7 * H,
               hasForfeited: true,
               isExcused: true,
            }),
            duelist("b", {
               scoredSeconds: 2 * H,
               hasForfeited: true,
               isExcused: true,
            })
         );

         // Both gave up, so the result falls back to who was ahead.
         expect(outcome.verdict).toBe("WIN");
         expect(outcome.winnerParticipantId).toBe("p_a");
      });
   });

   describe("excused duelists (Law L5)", () => {
      it("never punishes an excused loser, but the winner still wins", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { scoredSeconds: 8 * H }),
            duelist("b", { scoredSeconds: 1 * H, isExcused: true })
         );

         expect(outcome.verdict).toBe("WIN");
         expect(outcome.winnerParticipantId).toBe("p_a");
         expect(outcome.sides[1]).toMatchObject({
            isPunished: false,
            reasons: [],
            result: "LOSS",
         });
      });

      it("an excused forfeiter is not punished and the opponent still wins", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { scoredSeconds: 6 * H }),
            duelist("b", { hasForfeited: true, isExcused: true })
         );

         expect(outcome.verdict).toBe("FORFEIT");
         expect(outcome.sides[1].isPunished).toBe(false);
         expect(outcome.sides[1].reasons).toEqual([]);
      });

      it("excusing both leaves nobody punished", () => {
         const outcome = evaluateDuelOutcome(
            duelist("a", { isExcused: true }),
            duelist("b", { isExcused: true })
         );

         expect(outcome.sides.some((side) => side.isPunished)).toBe(false);
         expect(outcome.verdict).toBe("DRAW");
      });
   });

   describe("input validation", () => {
      it.each([
         ["the same participant", { participantId: "p_a" }],
         ["the same user", { userId: "u_a" }],
      ])("rejects %s on both sides", (_label, override) => {
         expect(() =>
            evaluateDuelOutcome(duelist("a"), duelist("b", override))
         ).toThrowError(
            expect.objectContaining({
               name: "DuelRuleError",
               code: "SAME_PARTICIPANT",
            })
         );
      });

      it.each([
         ["blank participantId", { participantId: "  " }],
         ["blank userId", { userId: "" }],
      ])("rejects a %s", (_label, override) => {
         expect(() =>
            evaluateDuelOutcome(duelist("a", override), duelist("b"))
         ).toThrowError(
            expect.objectContaining({ code: "INVALID_PARTICIPANT" })
         );
      });

      it.each([
         ["negative scored seconds", { scoredSeconds: -1 }],
         ["fractional scored seconds", { scoredSeconds: 1.5 }],
         ["NaN target seconds", { targetSeconds: Number.NaN }],
         ["negative target seconds", { targetSeconds: -5 }],
      ])("rejects %s", (_label, override) => {
         expect(() =>
            evaluateDuelOutcome(duelist("a"), duelist("b", override))
         ).toThrowError(DuelRuleError);
         expect(() =>
            evaluateDuelOutcome(duelist("a"), duelist("b", override))
         ).toThrowError(expect.objectContaining({ code: "INVALID_SECONDS" }));
      });
   });

   describe("consistency with the platform's lock rule", () => {
      const scores = [0, 1, 3 * H, 5 * H, 5 * H + 1, 9 * H];
      const targets = [0, 5 * H, 6 * H];
      const taskSets = [[], [{ status: "COMPLETED" }], [{ status: "PENDING" }]];

      it("matches evaluateLockOutcome for two solo teams across a grid of inputs", () => {
         let checked = 0;

         for (const sa of scores) {
            for (const sb of scores) {
               for (const ta of targets) {
                  for (const tb of targets) {
                     for (const tasksA of taskSets) {
                        for (const tasksB of taskSets) {
                           const outcome = evaluateDuelOutcome(
                              duelist("a", {
                                 scoredSeconds: sa,
                                 targetSeconds: ta,
                                 weeklyTasks: tasksA,
                              }),
                              duelist("b", {
                                 scoredSeconds: sb,
                                 targetSeconds: tb,
                                 weeklyTasks: tasksB,
                              })
                           );

                           const winners = resolveWinningTeamIds([
                              { teamId: "a", totalSeconds: sa },
                              { teamId: "b", totalSeconds: sb },
                           ]);
                           const lockA = evaluateLockOutcome({
                              targetSeconds: ta,
                              loggedSeconds: sa,
                              weeklyTasks: tasksA,
                              isInWinningTeam: winners.includes("a"),
                           });
                           const lockB = evaluateLockOutcome({
                              targetSeconds: tb,
                              loggedSeconds: sb,
                              weeklyTasks: tasksB,
                              isInWinningTeam: winners.includes("b"),
                           });

                           expect(outcome.sides[0].isPunished).toBe(
                              lockA.isPunished
                           );
                           expect(outcome.sides[0].reasons).toEqual(
                              lockA.reasons
                           );
                           expect(outcome.sides[1].isPunished).toBe(
                              lockB.isPunished
                           );
                           expect(outcome.sides[1].reasons).toEqual(
                              lockB.reasons
                           );
                           checked++;
                        }
                     }
                  }
               }
            }
         }

         expect(checked).toBe(
            scores.length ** 2 * targets.length ** 2 * taskSets.length ** 2
         );
      });

      it("the loser of a non-tied, non-forfeit duel is always punished", () => {
         for (const sa of scores) {
            for (const sb of scores) {
               if (sa === sb) continue;
               const outcome = evaluateDuelOutcome(
                  duelist("a", { scoredSeconds: sa, targetSeconds: 0 }),
                  duelist("b", { scoredSeconds: sb, targetSeconds: 0 })
               );
               const loser = sa > sb ? outcome.sides[1] : outcome.sides[0];
               expect(loser.isPunished).toBe(true);
               expect(loser.reasons).toContain("losing_team");
            }
         }
      });
   });

   describe("symmetry", () => {
      it("swapping the duelists swaps the sides and keeps the verdict", () => {
         const cases: [DuelParticipantInput, DuelParticipantInput][] = [
            [
               duelist("a", { scoredSeconds: 8 * H }),
               duelist("b", { scoredSeconds: 5 * H }),
            ],
            [
               duelist("a", { scoredSeconds: 4 * H }),
               duelist("b", { scoredSeconds: 4 * H }),
            ],
            [
               duelist("a", { scoredSeconds: 2 * H, hasForfeited: true }),
               duelist("b", { scoredSeconds: 6 * H }),
            ],
            [duelist("a"), duelist("b", { hasForfeited: true })],
         ];

         for (const [x, y] of cases) {
            const forward = evaluateDuelOutcome(x, y);
            const backward = evaluateDuelOutcome(y, x);

            expect(backward.verdict).toBe(forward.verdict);
            expect(backward.winnerParticipantId).toBe(
               forward.winnerParticipantId
            );
            expect(backward.marginSeconds).toBe(forward.marginSeconds);
            expect(backward.sides[0]).toEqual(forward.sides[1]);
            expect(backward.sides[1]).toEqual(forward.sides[0]);
         }
      });
   });
});

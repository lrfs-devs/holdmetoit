import { evaluateLockOutcome } from "@/features/accountability/domain/punishment";
import { calculateLeadMargin } from "@/features/leaderboard/domain/leaderboard";
import {
   DuelRuleError,
   type DuelOutcome,
   type DuelParticipantInput,
   type DuelPunishmentReason,
   type DuelSideOutcome,
   type DuelSideResult,
   type DuelVerdict,
} from "./duel.types";

function assertValidDuelist(label: string, input: DuelParticipantInput): void {
   if (!input.participantId?.trim() || !input.userId?.trim()) {
      throw new DuelRuleError(
         `${label} needs a participantId and a userId.`,
         "INVALID_PARTICIPANT"
      );
   }
   for (const [field, value] of [
      ["scoredSeconds", input.scoredSeconds],
      ["targetSeconds", input.targetSeconds],
   ] as const) {
      if (!Number.isInteger(value) || value < 0) {
         throw new DuelRuleError(
            `${label} ${field} must be a non-negative integer.`,
            "INVALID_SECONDS"
         );
      }
   }
}

interface SideEvaluation {
   reasons: DuelPunishmentReason[];
   isPunished: boolean;
   hoursDeficitSeconds: number;
}

/**
 * Evaluates one duelist with the platform's existing three-condition lock rule
 * (`evaluateLockOutcome`), so a duel can never drift from how every other
 * challenge is settled. Forfeits are layered on top: a forfeit always loses,
 * and the opponent of a forfeiter always counts as the winner.
 */
function evaluateSide(
   self: DuelParticipantInput,
   opponent: DuelParticipantInput,
   leads: boolean
): SideEvaluation {
   const selfForfeited = self.hasForfeited === true;
   const opponentForfeited = opponent.hasForfeited === true;

   // The opponent of a forfeiter always counts as the winner. (A forfeiter's
   // own head-to-head position is irrelevant: they are punished for forfeiting.)
   const isInWinningTeam = opponentForfeited || leads;

   const lock = evaluateLockOutcome({
      targetSeconds: self.targetSeconds,
      loggedSeconds: self.scoredSeconds,
      weeklyTasks: self.weeklyTasks ?? [],
      isInWinningTeam,
   });

   if (self.isExcused) {
      return {
         reasons: [],
         isPunished: false,
         hoursDeficitSeconds: lock.hoursDeficitSeconds,
      };
   }

   if (selfForfeited) {
      return {
         reasons: ["forfeited"],
         isPunished: true,
         hoursDeficitSeconds: lock.hoursDeficitSeconds,
      };
   }

   return {
      reasons: lock.reasons,
      isPunished: lock.isPunished,
      hoursDeficitSeconds: lock.hoursDeficitSeconds,
   };
}

/**
 * Settles a 1v1 duel at conclusion.
 *
 * Rules (the same three-condition lock rule as every challenge, applied to two
 * single-member teams):
 * - A duelist is SAVED only if they met their hours target, completed their
 *   weekly tasks, and did not lose the head-to-head.
 * - The side with strictly fewer scored seconds loses and is punished. Equal
 *   seconds is a draw: nobody loses the head-to-head.
 * - FORFEIT: a forfeiter is always punished and the opponent wins, but the
 *   opponent is still held to their own hours / tasks.
 * - DUAL_FAILURE: if both duelists end up punished (both missed targets,
 *   a winner who missed their own target, both forfeited, ...), there is no
 *   winner and both are punished.
 * - Excused duelists (Law L5) are never punished but are still compared.
 */
export function evaluateDuelOutcome(
   a: DuelParticipantInput,
   b: DuelParticipantInput
): DuelOutcome {
   assertValidDuelist("Duelist A", a);
   assertValidDuelist("Duelist B", b);

   if (a.participantId === b.participantId || a.userId === b.userId) {
      throw new DuelRuleError(
         "A duel needs two different participants.",
         "SAME_PARTICIPANT"
      );
   }

   const lead = calculateLeadMargin(a.scoredSeconds, b.scoredSeconds);
   const evalA = evaluateSide(
      a,
      b,
      lead.leader === "a" || lead.leader === "tie"
   );
   const evalB = evaluateSide(
      b,
      a,
      lead.leader === "b" || lead.leader === "tie"
   );

   const aForfeited = a.hasForfeited === true;
   const bForfeited = b.hasForfeited === true;

   let verdict: DuelVerdict;
   let winner: DuelParticipantInput | null = null;

   if (evalA.isPunished && evalB.isPunished) {
      verdict = "DUAL_FAILURE";
   } else if (aForfeited !== bForfeited) {
      verdict = "FORFEIT";
      winner = aForfeited ? b : a;
   } else if (lead.leader === "tie") {
      verdict = "DRAW";
   } else {
      verdict = "WIN";
      winner = lead.leader === "a" ? a : b;
   }

   const toSide = (
      input: DuelParticipantInput,
      evaluation: SideEvaluation
   ): DuelSideOutcome => {
      let result: DuelSideResult;
      if (winner) {
         result = winner.participantId === input.participantId ? "WIN" : "LOSS";
      } else {
         result = verdict === "DRAW" ? "DRAW" : "LOSS";
      }
      return {
         participantId: input.participantId,
         userId: input.userId,
         scoredSeconds: input.scoredSeconds,
         result,
         isPunished: evaluation.isPunished,
         reasons: evaluation.reasons,
         hoursDeficitSeconds: evaluation.hoursDeficitSeconds,
         hasForfeited: input.hasForfeited === true,
      };
   };

   return {
      verdict,
      winnerParticipantId: winner?.participantId ?? null,
      marginSeconds: lead.marginSeconds,
      sides: [toSide(a, evalA), toSide(b, evalB)],
   };
}

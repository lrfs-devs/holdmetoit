import { evaluateDuelOutcome } from "./duel-outcome";
import type { DuelParticipantInput } from "./duel.types";

export interface DuelSettlementInput extends DuelParticipantInput {
   teamId: string;
}

/** Turns the duel verdict into what results locking writes. */
export function settleDuel(a: DuelSettlementInput, b: DuelSettlementInput) {
   const outcome = evaluateDuelOutcome(a, b);
   const punishedParticipantIds: string[] = [];
   const savedParticipantIds: string[] = [];

   for (const input of [a, b]) {
      const side = outcome.sides.find(
         (s) => s.participantId === input.participantId
      );
      if (side?.isPunished) punishedParticipantIds.push(input.participantId);
      else if (!input.isExcused) savedParticipantIds.push(input.participantId);
   }

   const winner = [a, b].find(
      (s) => s.participantId === outcome.winnerParticipantId
   );
   const winningTeamIds = winner
      ? [winner.teamId]
      : outcome.verdict === "DRAW"
        ? [a.teamId, b.teamId]
        : [];

   const punishmentReasons = Object.fromEntries(
      outcome.sides.map((side) => [side.participantId, side.reasons])
   );

   return {
      punishedParticipantIds,
      savedParticipantIds,
      winningTeamIds,
      punishmentReasons,
   };
}

import { formatSecondsToHuman } from "@/features/study-logs/domain/duration";
import type { getDuelArena } from "../data/duel-arena";

type DuelArena = NonNullable<Awaited<ReturnType<typeof getDuelArena>>>;

/** Margin, pace and final verdict above a duel arena. */
export function DuelPanel({ arena }: { arena: DuelArena }) {
   const { names, scoreboard, outcome } = arena;
   const winner = outcome?.sides.findIndex(
      (s) => s.participantId === outcome.winnerParticipantId
   );
   const headline = outcome
      ? winner !== undefined && winner >= 0
         ? `${names[winner]} won the duel`
         : outcome.verdict === "DRAW"
           ? "The duel was a draw"
           : "Neither duelist made it"
      : scoreboard.leader === "tie"
        ? "Tied"
        : `${names[scoreboard.leader === "a" ? 0 : 1]} is ${scoreboard.marginLabel}`;

   return (
      <section className="mx-auto mt-4 max-w-2xl space-y-3 rounded-2xl border border-border-default bg-surface-primary p-4">
         <h2 className="text-base font-bold text-white">{headline}</h2>
         <ul className="space-y-1 text-sm text-text-tertiary">
            {scoreboard.sides.map((side, i) => (
               <li key={side.participantId}>
                  {names[i]}: {formatSecondsToHuman(side.scoredSeconds)} of{" "}
                  {formatSecondsToHuman(side.targetSeconds)}
                  {side.deficitSeconds
                     ? `, ${formatSecondsToHuman(side.deficitSeconds)} short`
                     : ""}
                  {scoreboard.status === "ACTIVE" &&
                  side.requiredDailyPaceSeconds
                     ? `, needs ${formatSecondsToHuman(side.requiredDailyPaceSeconds)} a day`
                     : ""}
               </li>
            ))}
         </ul>
      </section>
   );
}

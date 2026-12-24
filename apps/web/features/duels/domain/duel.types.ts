import type { LockReason } from "@/features/accountability/domain/punishment";

/**
 * Pure domain types for 1v1 duels (#159, KAN-26).
 * Zero framework / ORM imports (Law L7).
 *
 * Law L1: a duel is two `Team`s of `maxMembers = 1`, so every number here is
 * the same per-team math the rest of the platform uses; these types only name
 * the head-to-head view of it.
 */

/** Why a duelist was punished: the shared lock reasons plus an explicit forfeit. */
export type DuelPunishmentReason = LockReason | "forfeited";

/** Human-readable text for every duel punishment reason. */
export const DUEL_PUNISHMENT_REASON_LABELS: Record<
   DuelPunishmentReason,
   string
> = {
   hours_deficit: "Missed target hours",
   incomplete_weekly_tasks: "Incomplete weekly tasks",
   losing_team: "Lost the duel",
   forfeited: "Forfeited the duel",
};

/** One side of a duel, as scored by the platform's existing rules. */
export interface DuelParticipantInput {
   participantId: string;
   userId: string;
   /**
    * Seconds this duelist is credited with. Callers MUST pass the same value
    * the results-lock routine compares (withdrawal-filtered, daily-capped and
    * target-capped), so the scoreboard and the final result can never disagree.
    */
   scoredSeconds: number;
   targetSeconds: number;
   /** Challenge-linked weekly tasks. An empty list is vacuously complete. */
   weeklyTasks?: readonly { status: string }[];
   /** True once this duelist withdrew / gave up. A forfeit always loses. */
   hasForfeited?: boolean;
   /** Pardoned or excused (Law L5): never punished, still compared. */
   isExcused?: boolean;
}

/** What actions and notifications need to know about a duel invite. */
export interface DuelSummary {
   id: string;
   challengerId: string;
   opponentId: string;
   durationDays: number;
   targetSeconds: number;
   title: string | null;
   /** Set once the invite is accepted and the arena exists. */
   startAt: Date | null;
   endAt: Date | null;
   challengeId: string | null;
}

export type DuelVerdict =
   /** One duelist strictly outscored the other and the loser is punished. */
   | "WIN"
   /** Equal scored seconds; nobody lost the head-to-head. */
   | "DRAW"
   /** Both duelists were punished (e.g. both missed their targets). */
   | "DUAL_FAILURE"
   /** One duelist forfeited and the opponent was not punished. */
   | "FORFEIT";

export type DuelSideResult = "WIN" | "LOSS" | "DRAW";

export interface DuelSideOutcome {
   participantId: string;
   userId: string;
   scoredSeconds: number;
   result: DuelSideResult;
   isPunished: boolean;
   reasons: DuelPunishmentReason[];
   hoursDeficitSeconds: number;
   hasForfeited: boolean;
}

export interface DuelOutcome {
   verdict: DuelVerdict;
   /**
    * The head-to-head winner. `null` for DRAW and DUAL_FAILURE. Punishment is
    * reported per side: a winner can still be punished for their own
    * shortfalls only when the opponent was excused.
    */
   winnerParticipantId: string | null;
   /** Absolute difference in scored seconds. */
   marginSeconds: number;
   sides: readonly [DuelSideOutcome, DuelSideOutcome];
}

export type DuelRuleErrorCode =
   | "INVALID_PARTICIPANT"
   | "SAME_PARTICIPANT"
   | "INVALID_SECONDS"
   | "INVALID_TERMS";

export class DuelRuleError extends Error {
   readonly code: DuelRuleErrorCode;
   constructor(message: string, code: DuelRuleErrorCode) {
      super(message);
      this.name = "DuelRuleError";
      this.code = code;
   }
}

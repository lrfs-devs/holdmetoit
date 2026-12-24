import {
   calculateChallengeStatus,
   type ChallengeStatus,
} from "@/features/challenges/domain/challenge-lifecycle";
import {
   calculateLeadMargin,
   calculateSharePercentages,
   formatLeadMarginDelta,
   type LeadSide,
} from "@/features/leaderboard/domain/leaderboard";
import { DuelRuleError } from "./duel.types";

/**
 * Pure model for the direct duel scoreboard (#159): the live lead margin and
 * each duelist's catch-up deficit (Law L3). Zero framework imports (Law L7).
 * All time is UTC and all durations are integer seconds (Law L8).
 */

const DAY_SECONDS = 24 * 60 * 60;
const DAY_MS = DAY_SECONDS * 1000;

export interface DuelScoreboardSideInput {
   participantId: string;
   userId: string;
   /** Same scored seconds the final result uses (see `DuelParticipantInput`). */
   scoredSeconds: number;
   targetSeconds: number;
   hasForfeited?: boolean;
}

export interface DuelScoreboardInput {
   startAt: Date | string;
   endAt: Date | string;
   now?: Date;
   a: DuelScoreboardSideInput;
   b: DuelScoreboardSideInput;
}

export interface DuelScoreboardSide {
   participantId: string;
   userId: string;
   scoredSeconds: number;
   targetSeconds: number;
   /** 0-100, capped. A zero target counts as complete. */
   targetProgressPercent: number;
   /** Share of the combined scored time (0-100; both 0 when nothing logged). */
   sharePercent: number;
   isLeading: boolean;
   hasForfeited: boolean;
   /** Law L3: max(0, target - scored). */
   deficitSeconds: number;
   /**
    * Law L3: ceil(deficit / days remaining) to still hit the target. `null`
    * once the duel has ended (the deficit is final).
    */
   requiredDailyPaceSeconds: number | null;
   /** Seconds this side trails by (0 for the leader or when tied). */
   gapToLeadSeconds: number;
   /**
    * Extra seconds per remaining day needed to close the gap, ASSUMING the
    * leader logs nothing more. `null` for the leader or once the duel ended.
    */
   closeGapDailyPaceSeconds: number | null;
}

export interface DuelScoreboard {
   status: ChallengeStatus;
   leader: LeadSide;
   marginSeconds: number;
   /** `Tied` or `+Xh Ym Zs ahead`. */
   marginLabel: string;
   /** UPCOMING: total duel days. ACTIVE: days left (min 1). COMPLETED: 0. */
   daysRemaining: number;
   /** Seconds until `endAt`; 0 once ended. */
   secondsRemaining: number;
   sides: readonly [DuelScoreboardSide, DuelScoreboardSide];
}

function toTime(value: Date | string): number {
   return new Date(value).getTime();
}

function assertSide(label: string, side: DuelScoreboardSideInput): void {
   for (const [field, value] of [
      ["scoredSeconds", side.scoredSeconds],
      ["targetSeconds", side.targetSeconds],
   ] as const) {
      if (!Number.isInteger(value) || value < 0) {
         throw new DuelRuleError(
            `${label} ${field} must be a non-negative integer.`,
            "INVALID_SECONDS"
         );
      }
   }
}

function progressPercent(scored: number, target: number): number {
   if (target === 0) return 100;
   return Math.min(100, Math.round((scored / target) * 1000) / 10);
}

function perDay(seconds: number, days: number): number {
   return seconds === 0 ? 0 : Math.ceil(seconds / Math.max(1, days));
}

/**
 * Builds the duel scoreboard for `now`.
 *
 * `daysRemaining` is time-based (`ceil(timeLeft / 24h)`, never below 1 while
 * the duel is live) so the required pace is always finite and never rounds a
 * live duel down to zero days.
 */
export function buildDuelScoreboard(
   input: DuelScoreboardInput
): DuelScoreboard {
   assertSide("Duelist A", input.a);
   assertSide("Duelist B", input.b);

   const startMs = toTime(input.startAt);
   const endMs = toTime(input.endAt);
   if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      endMs <= startMs
   ) {
      throw new DuelRuleError(
         "A duel needs a valid start and a later end.",
         "INVALID_SECONDS"
      );
   }

   const now = input.now ?? new Date();
   const status = calculateChallengeStatus(
      { startAt: input.startAt, endAt: input.endAt },
      now
   );

   let daysRemaining: number;
   let secondsRemaining: number;
   if (status === "UPCOMING") {
      daysRemaining = Math.ceil((endMs - startMs) / DAY_MS);
      secondsRemaining = Math.ceil((endMs - now.getTime()) / 1000);
   } else if (status === "ACTIVE") {
      daysRemaining = Math.ceil((endMs - now.getTime()) / DAY_MS);
      secondsRemaining = Math.ceil((endMs - now.getTime()) / 1000);
   } else {
      daysRemaining = 0;
      secondsRemaining = 0;
   }
   const isOver = status === "COMPLETED";

   const lead = calculateLeadMargin(
      input.a.scoredSeconds,
      input.b.scoredSeconds
   );
   const share = calculateSharePercentages(
      input.a.scoredSeconds,
      input.b.scoredSeconds
   );

   const buildSide = (
      side: DuelScoreboardSideInput,
      key: "a" | "b",
      sharePercent: number
   ): DuelScoreboardSide => {
      const deficitSeconds = Math.max(
         0,
         side.targetSeconds - side.scoredSeconds
      );
      const trailing = lead.leader !== "tie" && lead.leader !== key;
      const gapToLeadSeconds = trailing ? lead.marginSeconds : 0;

      return {
         participantId: side.participantId,
         userId: side.userId,
         scoredSeconds: side.scoredSeconds,
         targetSeconds: side.targetSeconds,
         targetProgressPercent: progressPercent(
            side.scoredSeconds,
            side.targetSeconds
         ),
         sharePercent,
         isLeading: lead.leader === key,
         hasForfeited: side.hasForfeited === true,
         deficitSeconds,
         requiredDailyPaceSeconds: isOver
            ? null
            : perDay(deficitSeconds, daysRemaining),
         gapToLeadSeconds,
         closeGapDailyPaceSeconds:
            isOver || !trailing
               ? null
               : perDay(gapToLeadSeconds, daysRemaining),
      };
   };

   return {
      status,
      leader: lead.leader,
      marginSeconds: lead.marginSeconds,
      marginLabel: formatLeadMarginDelta(lead.marginSeconds),
      daysRemaining,
      secondsRemaining,
      sides: [
         buildSide(input.a, "a", share.ratioPercentageA),
         buildSide(input.b, "b", share.ratioPercentageB),
      ],
   };
}

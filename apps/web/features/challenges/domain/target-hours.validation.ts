import {
   formatSecondsToClock,
   MAX_WEEKLY_TARGET_SECONDS,
   MIN_WEEKLY_TARGET_SECONDS,
} from "@/features/study-logs/domain/duration";

export type TargetValidationResult =
   { ok: true } | { ok: false; code: string; message: string };

export interface WeeklyTargetBounds {
   minSeconds?: number;
   maxSeconds?: number;
}

function formatBoundLabel(seconds: number): string {
   if (seconds % 3_600 === 0) {
      const hours = seconds / 3_600;
      return `${hours} ${hours === 1 ? "hour" : "hours"}`;
   }
   return formatSecondsToClock(seconds);
}

/**
 * Guarantees the range contains at least one whole-hour target so the
 * whole-hour enrollment input always has something valid to submit.
 * If the configured range straddles no hour boundary, the upper bound widens
 * to the next whole hour (the minimum stays untouched).
 */
export function ensureWholeHourTargetRange(
   minSeconds: number,
   maxSeconds: number
): { minSeconds: number; maxSeconds: number } {
   const minWholeHour = Math.ceil(minSeconds / 3_600) * 3_600;
   if (minWholeHour <= maxSeconds) {
      return { minSeconds, maxSeconds };
   }
   return { minSeconds, maxSeconds: minWholeHour };
}

/**
 * Validates declared weekly target study time in seconds (Law L7 / Law L8).
 * Must be an integer within `[minSeconds, maxSeconds]` (defaults: 1h .. 105h).
 */
export function validateWeeklyTargetSeconds(
   targetSeconds: number,
   bounds?: WeeklyTargetBounds
): TargetValidationResult {
   const minSeconds = bounds?.minSeconds ?? MIN_WEEKLY_TARGET_SECONDS;
   const maxSeconds = bounds?.maxSeconds ?? MAX_WEEKLY_TARGET_SECONDS;

   if (!Number.isInteger(targetSeconds)) {
      return {
         ok: false,
         code: "INVALID_TARGET",
         message: "Weekly target must be a whole number of seconds.",
      };
   }

   if (targetSeconds < minSeconds) {
      return {
         ok: false,
         code: "TARGET_TOO_LOW",
         message: `Weekly target must be at least ${formatBoundLabel(minSeconds)}.`,
      };
   }

   if (targetSeconds > maxSeconds) {
      return {
         ok: false,
         code: "TARGET_TOO_HIGH",
         message: `Weekly target cannot exceed ${formatBoundLabel(maxSeconds)}.`,
      };
   }

   return { ok: true };
}

export function validateWeeklyGoalDescriptions(
   descriptions: string[]
): TargetValidationResult {
   const trimmed = descriptions.map((d) => d.trim());
   if (trimmed.length < 1 || trimmed.length > 10) {
      return {
         ok: false,
         code: "INVALID_GOAL_COUNT",
         message: "You must declare between 1 and 10 weekly goals.",
      };
   }
   if (trimmed.some((d) => d.length === 0)) {
      return {
         ok: false,
         code: "EMPTY_GOAL",
         message: "Weekly goals cannot be empty.",
      };
   }
   return { ok: true };
}

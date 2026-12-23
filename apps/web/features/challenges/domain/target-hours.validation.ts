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
 * Parses decimal weekly hours into integer seconds. A comma or period may be
 * used as the decimal separator, and fractional seconds are rounded half up.
 */
export function parseWeeklyTargetHoursToSeconds(input: string): number | null {
   const trimmed = input.trim();
   if (trimmed.length === 0 || trimmed.length > 24) return null;

   const match = /^(\d+)(?:[.,](\d+))?$/.exec(trimmed);
   if (!match) return null;

   const wholeHours = BigInt(match[1]);
   const fractionDigits = match[2] ?? "";
   const denominator = BigInt(10) ** BigInt(fractionDigits.length);
   const fractionNumerator = BigInt(fractionDigits || "0");
   const fractionalSeconds =
      fractionDigits.length === 0
         ? BigInt(0)
         : (fractionNumerator * BigInt(7_200) + denominator) /
           (BigInt(2) * denominator);
   const totalSeconds = wholeHours * BigInt(3_600) + fractionalSeconds;

   if (totalSeconds > BigInt(Number.MAX_SAFE_INTEGER)) return null;
   return Number(totalSeconds);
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

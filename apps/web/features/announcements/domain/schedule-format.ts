export type OffsetDirection = "at" | "before" | "after";
export type OffsetUnit = "seconds" | "minutes" | "hours" | "days";
export type LeadUnit = "hours" | "days";

export interface HumanOffset {
   direction: OffsetDirection;
   amount: number;
   unit: OffsetUnit;
}

export interface HumanLead {
   amount: number;
   unit: LeadUnit;
}

export const OFFSET_BOUNDS = {
   createdLeadSec: { min: -86_400, max: 604_800 },
   startedOffsetSec: { min: -604_800, max: 604_800 },
   endedOffsetSec: { min: -604_800, max: 604_800 },
} as const;

export type OffsetField = keyof typeof OFFSET_BOUNDS;

export const REMINDER_LEAD_BOUNDS = { min: 1, max: 168 } as const;
export const DEFAULT_REMINDER_LEAD_HOURS = 12;

const UNIT_SECONDS: Record<OffsetUnit, number> = {
   seconds: 1,
   minutes: 60,
   hours: 3600,
   days: 86_400,
};

function chooseOffsetUnit(seconds: number): OffsetUnit {
   if (seconds % UNIT_SECONDS.days === 0) return "days";
   if (seconds % UNIT_SECONDS.hours === 0) return "hours";
   if (seconds % UNIT_SECONDS.minutes === 0) return "minutes";
   return "seconds";
}

/**
 * Converts stored offset seconds into human direction/amount/unit values.
 * `zeroDirection` lets callers show "At start"/"At end" for zero, or "After"
 * for creation delays. Exact seconds are preserved when not divisible by 60.
 */
export function splitOffset(
   seconds: number | null | undefined,
   zeroDirection: "at" | "after" = "at"
): HumanOffset {
   if (seconds === null || seconds === undefined) {
      return { direction: zeroDirection, amount: 0, unit: "minutes" };
   }
   const rounded = Math.round(seconds);
   if (!Number.isFinite(rounded) || rounded === 0) {
      return { direction: zeroDirection, amount: 0, unit: "minutes" };
   }

   const magnitude = Math.abs(rounded);
   const unit = chooseOffsetUnit(magnitude);
   return {
      direction: rounded < 0 ? "before" : "after",
      amount: magnitude / UNIT_SECONDS[unit],
      unit,
   };
}

/** Converts human direction/amount/unit back into integer offset seconds. */
export function combineOffset(
   direction: OffsetDirection,
   amount: number,
   unit: OffsetUnit
): number {
   if (direction === "at") return 0;
   if (!Number.isFinite(amount) || amount < 0) {
      throw new Error("Offset amount must be zero or greater.");
   }
   const seconds = Math.round(amount * UNIT_SECONDS[unit]);
   if (!Number.isFinite(seconds)) {
      throw new Error("Offset value is not valid.");
   }
   return direction === "before" ? -seconds : seconds;
}

export function isOffsetWithinBounds(
   field: OffsetField,
   seconds: number
): boolean {
   const bounds = OFFSET_BOUNDS[field];
   return (
      Number.isInteger(seconds) &&
      seconds >= bounds.min &&
      seconds <= bounds.max
   );
}

export function splitLeadHours(hours: number | null | undefined): HumanLead {
   const raw =
      hours === null || hours === undefined ? Number.NaN : Number(hours);
   const value = Number.isFinite(raw)
      ? Math.max(
           REMINDER_LEAD_BOUNDS.min,
           Math.min(REMINDER_LEAD_BOUNDS.max, Math.round(raw))
        )
      : DEFAULT_REMINDER_LEAD_HOURS;
   if (value >= 24 && value % 24 === 0) {
      return { amount: value / 24, unit: "days" };
   }
   return { amount: value, unit: "hours" };
}

export function combineLeadHours(amount: number, unit: LeadUnit): number {
   if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Reminder lead time must be greater than zero.");
   }
   const exactHours = unit === "days" ? amount * 24 : amount;
   if (!Number.isInteger(exactHours)) {
      throw new Error("Reminder lead time must be a whole number of hours.");
   }
   if (
      exactHours < REMINDER_LEAD_BOUNDS.min ||
      exactHours > REMINDER_LEAD_BOUNDS.max
   ) {
      throw new Error("Reminder lead time must be between 1 hour and 7 days.");
   }
   return exactHours;
}

export function isLeadHoursValid(hours: number): boolean {
   return (
      Number.isInteger(hours) &&
      hours >= REMINDER_LEAD_BOUNDS.min &&
      hours <= REMINDER_LEAD_BOUNDS.max
   );
}

export function formatLeadHoursLabel(hours: number): string {
   const { amount, unit } = splitLeadHours(hours);
   const label = unit === "days" ? "day" : "hour";
   return `${amount} ${label}${amount === 1 ? "" : "s"}`;
}

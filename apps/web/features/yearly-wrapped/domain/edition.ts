import type { DayKey, EditionConfig } from "./annual.types";

// These instants are independent of both the host clock and the viewer's timezone.
export const CUTOFF_EXCLUSIVE = "2026-12-14T00:00:00.000Z";
export const START_INCLUSIVE = "2026-01-01T00:00:00.000Z";
const fixed = {
   year: 2026,
   zone: "UTC",
   through: "2026-12-13",
   releaseAt: "2026-12-23T18:30:00.000Z",
   homeUntilExclusive: "2027-01-06T18:30:00.000Z",
   rulesVersion: 1,
   templateVersion: 1,
} as const;

export function assertDay(date: string) {
   if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
   )
      throw new RangeError("Invalid calendar date");
}
export function instant(value: string) {
   const ms = Date.parse(value);
   if (
      !Number.isFinite(ms) ||
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(
         value
      )
   )
      throw new RangeError("Invalid ISO timestamp");
   assertDay(value.slice(0, 10));
   return ms;
}
export function utcDay(value: string): DayKey {
   return new Date(instant(value)).toISOString().slice(0, 10);
}
export function requireInteger(
   value: number,
   min = 0,
   max = Number.MAX_SAFE_INTEGER
) {
   if (!Number.isSafeInteger(value) || value < min || value > max)
      throw new RangeError("Invalid integer in annual evidence");
   return value;
}
export function edition2026(
   coverageStart: DayKey,
   dailyCapSeconds: number
): EditionConfig {
   assertDay(coverageStart);
   if (coverageStart < "2026-01-01" || coverageStart > fixed.through)
      throw new RangeError("Invalid coverage start");
   requireInteger(dailyCapSeconds, 1, 86400);
   return { ...fixed, coverageStart, dailyCapSeconds };
}
export function assertEdition(config: EditionConfig) {
   edition2026(config.coverageStart, config.dailyCapSeconds);
   for (const [key, value] of Object.entries(fixed)) {
      if (config[key as keyof typeof fixed] !== value)
         throw new RangeError("Unexpected 2026 edition settings");
   }
}
export function byKey(a: string, b: string) {
   return a < b ? -1 : a > b ? 1 : 0;
}

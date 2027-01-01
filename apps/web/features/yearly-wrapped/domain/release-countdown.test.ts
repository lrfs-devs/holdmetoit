import { describe, expect, it } from "vitest";
import {
   countdownParts,
   formatCountdown,
   remainingMs,
} from "./release-countdown";

describe("release countdown", () => {
   it("computes remaining milliseconds and clamps elapsed/invalid input to zero", () => {
      const target = "2026-12-24T00:00:00.000Z";
      expect(remainingMs(target, Date.parse("2026-12-23T00:00:00.000Z"))).toBe(
         86_400_000
      );
      expect(remainingMs(target, Date.parse("2026-12-25T00:00:00.000Z"))).toBe(
         0
      );
      expect(remainingMs("not-a-date", 1_000)).toBe(0);
      expect(remainingMs(null, 1_000)).toBe(0);
      expect(remainingMs(undefined, 1_000)).toBe(0);
   });

   it("splits days, hours, minutes and seconds", () => {
      const ms = ((2 * 24 + 3) * 3600 + 14 * 60 + 5) * 1000;
      expect(countdownParts(ms)).toEqual({
         days: 2,
         hours: 3,
         minutes: 14,
         seconds: 5,
      });
   });

   it("formats with a day prefix and padded clock", () => {
      expect(formatCountdown(((2 * 24 + 3) * 3600 + 14 * 60 + 5) * 1000)).toBe(
         "2d 03:14:05"
      );
      expect(formatCountdown((3 * 3600 + 4 * 60 + 5) * 1000)).toBe("03:04:05");
   });

   it("clamps zero, negative and non-finite values to 00:00:00", () => {
      expect(formatCountdown(0)).toBe("00:00:00");
      expect(formatCountdown(-5_000)).toBe("00:00:00");
      expect(formatCountdown(Number.NaN)).toBe("00:00:00");
   });
});

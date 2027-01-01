import { describe, expect, it } from "vitest";
import {
   combineLeadHours,
   combineOffset,
   formatLeadHoursLabel,
   isLeadHoursValid,
   isOffsetWithinBounds,
   splitLeadHours,
   splitOffset,
} from "./schedule-format";

describe("schedule-format offsets", () => {
   it("maps zero and null offsets to the requested zero direction", () => {
      expect(splitOffset(null)).toEqual({
         direction: "at",
         amount: 0,
         unit: "minutes",
      });
      expect(splitOffset(0, "after")).toEqual({
         direction: "after",
         amount: 0,
         unit: "minutes",
      });
   });

   it("chooses the largest exact unit for positive and negative offsets", () => {
      expect(splitOffset(7200)).toEqual({
         direction: "after",
         amount: 2,
         unit: "hours",
      });
      expect(splitOffset(-172800)).toEqual({
         direction: "before",
         amount: 2,
         unit: "days",
      });
      expect(splitOffset(-5400)).toEqual({
         direction: "before",
         amount: 90,
         unit: "minutes",
      });
   });

   it("preserves exact seconds when not divisible by a minute", () => {
      expect(splitOffset(90)).toEqual({
         direction: "after",
         amount: 90,
         unit: "seconds",
      });
   });

   it("round-trips offsets through combineOffset", () => {
      const cases = [
         [0, "after", 0, "minutes"] as const,
         [-3600, "before", 1, "hours"] as const,
         [172800, "after", 2, "days"] as const,
         [-5400, "before", 90, "minutes"] as const,
      ];
      for (const [expected, direction, amount, unit] of cases) {
         expect(combineOffset(direction, amount, unit)).toBe(expected);
      }
      expect(combineOffset("at", 99, "hours")).toBe(0);
   });

   it("rejects negative or non-finite amounts", () => {
      expect(() => combineOffset("after", -1, "minutes")).toThrow();
      expect(() => combineOffset("after", Number.NaN, "minutes")).toThrow();
   });

   it("checks schema bounds per field", () => {
      expect(isOffsetWithinBounds("createdLeadSec", 604800)).toBe(true);
      expect(isOffsetWithinBounds("createdLeadSec", 604801)).toBe(false);
      expect(isOffsetWithinBounds("startedOffsetSec", -604800)).toBe(true);
      expect(isOffsetWithinBounds("startedOffsetSec", -604801)).toBe(false);
      expect(isOffsetWithinBounds("endedOffsetSec", -3600)).toBe(true);
      expect(isOffsetWithinBounds("endedOffsetSec", 12.5)).toBe(false);
   });
});

describe("schedule-format reminder lead hours", () => {
   it("splits whole days into the largest unit", () => {
      expect(splitLeadHours(48)).toEqual({ amount: 2, unit: "days" });
      expect(splitLeadHours(12)).toEqual({ amount: 12, unit: "hours" });
      expect(splitLeadHours(null)).toEqual({ amount: 12, unit: "hours" });
   });

   it("combines hours and days with validation", () => {
      expect(combineLeadHours(12, "hours")).toBe(12);
      expect(combineLeadHours(2, "days")).toBe(48);
      expect(() => combineLeadHours(0, "hours")).toThrow();
      expect(() => combineLeadHours(8, "days")).toThrow();
      expect(() => combineLeadHours(1.5, "hours")).toThrow();
   });

   it("validates lead bounds and labels", () => {
      expect(isLeadHoursValid(1)).toBe(true);
      expect(isLeadHoursValid(168)).toBe(true);
      expect(isLeadHoursValid(0)).toBe(false);
      expect(isLeadHoursValid(169)).toBe(false);
      expect(formatLeadHoursLabel(12)).toBe("12 hours");
      expect(formatLeadHoursLabel(24)).toBe("1 day");
   });
});

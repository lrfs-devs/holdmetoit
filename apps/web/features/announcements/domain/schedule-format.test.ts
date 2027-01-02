import { describe, expect, it } from "vitest";
import {
   combineOffset,
   isOffsetWithinBounds,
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

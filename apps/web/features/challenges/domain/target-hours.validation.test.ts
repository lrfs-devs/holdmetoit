import { describe, expect, it } from "vitest";
import {
   ensureWholeHourTargetRange,
   validateWeeklyTargetSeconds,
} from "./target-hours.validation";

describe("ensureWholeHourTargetRange", () => {
   it("widens the upper bound when no whole hour fits the range", () => {
      expect(ensureWholeHourTargetRange(5_400, 6_300)).toEqual({
         minSeconds: 5_400,
         maxSeconds: 7_200,
      });
   });

   it("leaves ranges that already contain a whole hour unchanged", () => {
      expect(ensureWholeHourTargetRange(3_600, 7_200)).toEqual({
         minSeconds: 3_600,
         maxSeconds: 7_200,
      });
      expect(ensureWholeHourTargetRange(5_400, 10_800)).toEqual({
         minSeconds: 5_400,
         maxSeconds: 10_800,
      });
   });
});

describe("validateWeeklyTargetSeconds", () => {
   it("accepts valid weekly targets between 1h and 105h", () => {
      expect(validateWeeklyTargetSeconds(3_600)).toEqual({ ok: true }); // 1h
      expect(validateWeeklyTargetSeconds(126_000)).toEqual({ ok: true }); // 35h
      expect(validateWeeklyTargetSeconds(378_000)).toEqual({ ok: true }); // 105h
   });

   it("rejects non-integer seconds", () => {
      const result = validateWeeklyTargetSeconds(3600.5);
      expect(result.ok).toBe(false);
      if (!result.ok) {
         expect(result.code).toBe("INVALID_TARGET");
      }
   });

   it("rejects targets below 1 hour", () => {
      const result = validateWeeklyTargetSeconds(3_599);
      expect(result.ok).toBe(false);
      if (!result.ok) {
         expect(result.code).toBe("TARGET_TOO_LOW");
      }
   });

   it("rejects targets above 105 hours", () => {
      const result = validateWeeklyTargetSeconds(378_001);
      expect(result.ok).toBe(false);
      if (!result.ok) {
         expect(result.code).toBe("TARGET_TOO_HIGH");
      }
   });

   it("validates against custom min/max weekly target bounds", () => {
      const customBounds = { minSeconds: 7_200, maxSeconds: 504_000 }; // 2h .. 140h
      expect(validateWeeklyTargetSeconds(504_000, customBounds)).toEqual({
         ok: true,
      });
      expect(validateWeeklyTargetSeconds(3_600, customBounds)).toEqual({
         ok: false,
         code: "TARGET_TOO_LOW",
         message: "Weekly target must be at least 2 hours.",
      });
      expect(validateWeeklyTargetSeconds(540_000, customBounds)).toEqual({
         ok: false,
         code: "TARGET_TOO_HIGH",
         message: "Weekly target cannot exceed 140 hours.",
      });
   });
});

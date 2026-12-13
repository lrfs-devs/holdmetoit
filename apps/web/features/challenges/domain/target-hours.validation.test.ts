import { describe, expect, it } from "vitest";
import {
   parseWeeklyTargetHoursToSeconds,
   validateWeeklyTargetSeconds,
} from "./target-hours.validation";

describe("parseWeeklyTargetHoursToSeconds", () => {
   it.each(["24.5", "24,5"])(
      "parses %s as 24 hours and 30 minutes",
      (input) => {
         expect(parseWeeklyTargetHoursToSeconds(input)).toBe(88_200);
      }
   );

   it("parses whole hours and rounds fractional seconds half up", () => {
      expect(parseWeeklyTargetHoursToSeconds("24")).toBe(86_400);
      expect(parseWeeklyTargetHoursToSeconds("1.00014")).toBe(3_601);
      expect(parseWeeklyTargetHoursToSeconds("1.00013")).toBe(3_600);
   });

   it.each(["", "24..5", "24,5.0", "-24.5", "1e2", "24."])(
      "rejects malformed target %j",
      (input) => {
         expect(parseWeeklyTargetHoursToSeconds(input)).toBeNull();
      }
   );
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

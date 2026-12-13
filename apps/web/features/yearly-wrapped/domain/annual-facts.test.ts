import { describe, expect, it } from "vitest";
import { formatSecondsToClock } from "@/features/study-logs/domain/duration";
import { buildAnnualReport } from "./annual-facts";
import { comeback, config, empty, oneDay, overlap } from "../test/fixtures";

describe("2026 edition golden facts", () => {
   it("takes the capped maximum across events, preserving leave and the final second", () => {
      const report = buildAnnualReport(config, overlap());
      const a = report.members.get("A")!;
      expect(a).toMatchObject({
         totalSeconds: 68401,
         activeDays: 3,
         longestRun: 2,
         bestDay: { date: "2026-12-11", seconds: 50400 },
         bestWeek: null,
      });
      expect(a.days.map((d) => d.seconds)).toEqual([18000, 50400, 0, 1]);
      expect(a.days[2].state).toBe("leave");
      expect(formatSecondsToClock(a.totalSeconds)).toBe("19:00:01");
      expect(report.community).toEqual({
         totalSeconds: 79201,
         activeMembers: 3,
      });
   });
   it("recovers the largest pace gap only with a reached target", () => {
      const a = buildAnnualReport(config, [comeback()]).members.get("A")!;
      expect(a.recoveryCount).toBe(1);
      expect(a.bestRecovery).toMatchObject({
         gapDate: "2026-12-11",
         gapSeconds: 10800,
         targetSeconds: 43200,
      });
      expect(a.bestRecovery?.points.map((p) => p.creditedSeconds)).toEqual([
         3600, 10800, 25200, 43200,
      ]);
      expect(a.bestRecovery?.points.map((p) => p.paceSeconds)).toEqual([
         10800, 21600, 32400, 43200,
      ]);
      expect(
         buildAnnualReport(config, [comeback(4)]).members.get("A")
      ).toMatchObject({ recoveryCount: 0, bestRecovery: null });
   });
   it("distinguishes no activity from a single short day", () => {
      expect(buildAnnualReport(config, [empty()]).community).toEqual({
         totalSeconds: 0,
         activeMembers: 0,
      });
      expect(
         buildAnnualReport(config, [oneDay()]).members.get("A")
      ).toMatchObject({
         totalSeconds: 1020,
         activeDays: 1,
         longestRun: 1,
         bestWeek: null,
         unpardonedCount: null,
         verifiedTasksDone: null,
      });
   });
});

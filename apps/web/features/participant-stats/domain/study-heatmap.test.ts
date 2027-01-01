import { describe, expect, it } from "vitest";
import {
   buildStudyHeatmapGrid,
   formatHeatmapDate,
   formatHeatmapDaySummary,
   getHeatmapIntensityLevel,
   HEATMAP_WEEKS_COUNT,
} from "./study-heatmap";

describe("study-heatmap domain logic", () => {
   describe("getHeatmapIntensityLevel", () => {
      it("maps duration seconds into levels 0..4", () => {
         expect(getHeatmapIntensityLevel(0)).toBe(0);
         expect(getHeatmapIntensityLevel(-60)).toBe(0);
         expect(getHeatmapIntensityLevel(1)).toBe(1);
         expect(getHeatmapIntensityLevel(7199)).toBe(1); // < 2h
         expect(getHeatmapIntensityLevel(7200)).toBe(2); // 2h
         expect(getHeatmapIntensityLevel(14399)).toBe(2); // < 4h
         expect(getHeatmapIntensityLevel(14400)).toBe(3); // 4h
         expect(getHeatmapIntensityLevel(21599)).toBe(3); // < 6h
         expect(getHeatmapIntensityLevel(21600)).toBe(4); // 6h+
         expect(getHeatmapIntensityLevel(43200)).toBe(4); // 12h
      });
   });

   describe("formatHeatmapDate & formatHeatmapDaySummary", () => {
      it("formats UTC date key cleanly", () => {
         expect(formatHeatmapDate("2026-12-11")).toBe("Dec 11, 2026");
         expect(formatHeatmapDate("2026-01-05")).toBe("Jan 5, 2026");
      });

      it("formats study, leave, and empty day summaries", () => {
         expect(formatHeatmapDaySummary(16200, false)).toEqual({
            durationClock: "04:30:00",
            durationHuman: "4h 30m",
            summaryText: "04:30:00 (4h 30m)",
         });
         expect(formatHeatmapDaySummary(0, true)).toEqual({
            durationClock: "00:00:00",
            durationHuman: "0s",
            summaryText: "On Leave (00:00:00)",
         });
         expect(formatHeatmapDaySummary(0, false)).toEqual({
            durationClock: "00:00:00",
            durationHuman: "0s",
            summaryText: "No study recorded",
         });
      });
   });

   describe("buildStudyHeatmapGrid", () => {
      const refDate = new Date("2026-12-11T12:00:00.000Z"); // Friday

      it("builds 53 week columns ending on referenceDate and omits future days in final week", () => {
         const grid = buildStudyHeatmapGrid([], refDate);

         expect(grid.weeks).toHaveLength(HEATMAP_WEEKS_COUNT);
         expect(grid.endDate).toBe("2026-12-11");
         expect(grid.totalSeconds).toBe(0);
         expect(grid.activeDays).toBe(0);

         const lastWeek = grid.weeks[grid.weeks.length - 1];
         expect(lastWeek).toHaveLength(7);
         // Friday is index 5 (non-null, isToday), Saturday is index 6 (null)
         expect(lastWeek[5]?.date).toBe("2026-12-11");
         expect(lastWeek[5]?.isToday).toBe(true);
         expect(lastWeek[6]).toBeNull();
      });

      it("aggregates same-day logs and assigns intensity levels and totals", () => {
         const grid = buildStudyHeatmapGrid(
            [
               { date: "2026-12-10", durationSeconds: 3600 }, // 1h
               { date: "2026-12-10", durationSeconds: 7200 }, // +2h -> 3h total (level 2)
               { date: "2026-12-11", durationSeconds: 21600 }, // 6h (level 4)
               { date: "2026-12-09", durationSeconds: 0, isLeave: true },
               { date: "2020-01-01", durationSeconds: 99999 }, // Outside 53w window
            ],
            refDate
         );

         expect(grid.totalSeconds).toBe(32400); // 9h inside window
         expect(grid.totalClock).toBe("09:00:00");
         expect(grid.totalHuman).toBe("9h");
         expect(grid.activeDays).toBe(2);

         const lastWeek = grid.weeks[grid.weeks.length - 1];
         expect(lastWeek[3]?.summaryText).toBe("On Leave (00:00:00)");
         expect(lastWeek[3]?.level).toBe(0);
         expect(lastWeek[4]?.durationSeconds).toBe(10800);
         expect(lastWeek[4]?.level).toBe(2);
         expect(lastWeek[4]?.ariaLabel).toBe("Dec 10, 2026: 03:00:00 (3h)");
         expect(lastWeek[5]?.level).toBe(4);
      });

      it("produces non-overlapping month labels across the 53-week range", () => {
         const grid = buildStudyHeatmapGrid([], refDate);
         expect(grid.monthLabels.length).toBeGreaterThanOrEqual(11);
         for (let i = 1; i < grid.monthLabels.length; i++) {
            expect(
               grid.monthLabels[i].weekIndex - grid.monthLabels[i - 1].weekIndex
            ).toBeGreaterThanOrEqual(3);
         }
      });
   });
});

import {
   formatSecondsToClock,
   formatSecondsToHuman,
} from "@/features/study-logs/domain/duration";
import { toUtcDateKey } from "./global-profile";
import type { StudyActivityDay } from "./global-profile.types";

/**
 * Pure domain logic for the GitHub-style daily study activity heatmap.
 * Governed by Law L7 (Pure Domain Isolation): Zero Next.js, React, or Prisma imports.
 */

export type HeatmapIntensityLevel = 0 | 1 | 2 | 3 | 4;

export interface StudyHeatmapCell {
   date: string;
   dateFormatted: string;
   durationSeconds: number;
   durationClock: string;
   durationHuman: string;
   isLeave: boolean;
   isToday: boolean;
   level: HeatmapIntensityLevel;
   summaryText: string;
   ariaLabel: string;
}

export interface StudyHeatmapMonthLabel {
   weekIndex: number;
   label: string;
}

export interface StudyHeatmapGrid {
   weeks: (StudyHeatmapCell | null)[][];
   monthLabels: StudyHeatmapMonthLabel[];
   totalSeconds: number;
   totalClock: string;
   totalHuman: string;
   activeDays: number;
   startDate: string;
   endDate: string;
}

export const HEATMAP_WEEKS_COUNT = 53;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MONTH_SHORT_NAMES = [
   "Jan",
   "Feb",
   "Mar",
   "Apr",
   "May",
   "Jun",
   "Jul",
   "Aug",
   "Sep",
   "Oct",
   "Nov",
   "Dec",
];

/** Maps daily study duration (in integer seconds) to a 0..4 heatmap intensity level. */
export function getHeatmapIntensityLevel(
   durationSeconds: number
): HeatmapIntensityLevel {
   const safeSeconds = Math.max(0, Math.floor(durationSeconds || 0));
   if (safeSeconds <= 0) return 0;
   if (safeSeconds < 2 * 3_600) return 1;
   if (safeSeconds < 4 * 3_600) return 2;
   if (safeSeconds < 6 * 3_600) return 3;
   return 4;
}

/** Formats a UTC `YYYY-MM-DD` key as e.g. `Dec 11, 2026`. */
export function formatHeatmapDate(dateKey: string): string {
   const [yearStr, monthStr, dayStr] = dateKey.split("-");
   const year = Number(yearStr);
   const monthIdx = Number(monthStr) - 1;
   const day = Number(dayStr);
   const monthName = MONTH_SHORT_NAMES[monthIdx] ?? monthStr;
   return `${monthName} ${day}, ${year}`;
}

/** Formats accessible summary and hover copy for a single heatmap day. */
export function formatHeatmapDaySummary(
   durationSeconds: number,
   isLeave: boolean
): {
   durationClock: string;
   durationHuman: string;
   summaryText: string;
} {
   const safeSeconds = Math.max(0, Math.floor(durationSeconds || 0));
   const durationClock = formatSecondsToClock(safeSeconds);
   const durationHuman = formatSecondsToHuman(safeSeconds);

   if (safeSeconds > 0) {
      return {
         durationClock,
         durationHuman,
         summaryText: `${durationClock} (${durationHuman})`,
      };
   }

   if (isLeave) {
      return {
         durationClock,
         durationHuman,
         summaryText: "On Leave (00:00:00)",
      };
   }

   return {
      durationClock,
      durationHuman,
      summaryText: "No study recorded",
   };
}

/**
 * Builds a rolling 53-week GitHub-style calendar heatmap grid ending on `referenceDate` (UTC).
 */
export function buildStudyHeatmapGrid(
   activity: StudyActivityDay[] = [],
   referenceDate: Date = new Date()
): StudyHeatmapGrid {
   const endUtc = new Date(
      Date.UTC(
         referenceDate.getUTCFullYear(),
         referenceDate.getUTCMonth(),
         referenceDate.getUTCDate()
      )
   );
   const endKey = toUtcDateKey(endUtc);

   // Align start to Sunday of the week 52 weeks prior to endUtc's week
   const endWeekDay = endUtc.getUTCDay(); // 0 = Sun .. 6 = Sat
   const endWeekSundayMs = endUtc.getTime() - endWeekDay * MS_PER_DAY;
   const startMs = endWeekSundayMs - (HEATMAP_WEEKS_COUNT - 1) * 7 * MS_PER_DAY;
   const startKey = toUtcDateKey(new Date(startMs));

   // Index activity by normalized YYYY-MM-DD key (summing if duplicate keys appear)
   const activityMap = new Map<
      string,
      { durationSeconds: number; isLeave: boolean }
   >();
   for (const entry of activity) {
      if (!entry?.date) continue;
      const key = entry.date.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;

      const safeSeconds = Math.max(0, Math.floor(entry.durationSeconds || 0));
      const existing = activityMap.get(key);
      if (existing) {
         activityMap.set(key, {
            durationSeconds: existing.durationSeconds + safeSeconds,
            isLeave: existing.isLeave || Boolean(entry.isLeave),
         });
      } else {
         activityMap.set(key, {
            durationSeconds: safeSeconds,
            isLeave: Boolean(entry.isLeave),
         });
      }
   }

   const weeks: (StudyHeatmapCell | null)[][] = [];
   const monthLabels: StudyHeatmapMonthLabel[] = [];
   let totalSeconds = 0;
   let activeDays = 0;
   let lastMonthIndex: number | null = null;
   let lastLabelWeekIndex = -99;

   for (let weekIdx = 0; weekIdx < HEATMAP_WEEKS_COUNT; weekIdx++) {
      const weekColumn: (StudyHeatmapCell | null)[] = [];

      for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
         const cellDateMs = startMs + (weekIdx * 7 + dayIdx) * MS_PER_DAY;
         if (cellDateMs > endUtc.getTime()) {
            weekColumn.push(null);
            continue;
         }

         const cellDate = new Date(cellDateMs);
         const dateKey = toUtcDateKey(cellDate);
         const record = activityMap.get(dateKey);
         const durationSeconds = record?.durationSeconds ?? 0;
         const isLeave = Boolean(record?.isLeave) && durationSeconds === 0;

         if (durationSeconds > 0) {
            totalSeconds += durationSeconds;
            activeDays += 1;
         }

         const dateFormatted = formatHeatmapDate(dateKey);
         const { durationClock, durationHuman, summaryText } =
            formatHeatmapDaySummary(durationSeconds, isLeave);

         weekColumn.push({
            date: dateKey,
            dateFormatted,
            durationSeconds,
            durationClock,
            durationHuman,
            isLeave,
            isToday: dateKey === endKey,
            level: getHeatmapIntensityLevel(durationSeconds),
            summaryText,
            ariaLabel: `${dateFormatted}: ${summaryText}`,
         });
      }

      weeks.push(weekColumn);

      // Compute month label from the first non-null day in this column
      const firstCell = weekColumn.find((c) => c !== null);
      if (firstCell) {
         const [, monthStr, dayStr] = firstCell.date.split("-");
         const monthIdx = Number(monthStr) - 1;
         const dayOfMonth = Number(dayStr);
         const label = MONTH_SHORT_NAMES[monthIdx] ?? "";

         if (lastMonthIndex === null) {
            lastMonthIndex = monthIdx;
            // Only label week 0 if at least half the month remains in view
            if (dayOfMonth <= 15 && label) {
               monthLabels.push({ weekIndex: weekIdx, label });
               lastLabelWeekIndex = weekIdx;
            }
         } else if (monthIdx !== lastMonthIndex) {
            lastMonthIndex = monthIdx;
            if (weekIdx - lastLabelWeekIndex >= 3 && label) {
               monthLabels.push({ weekIndex: weekIdx, label });
               lastLabelWeekIndex = weekIdx;
            }
         }
      }
   }

   return {
      weeks,
      monthLabels,
      totalSeconds,
      totalClock: formatSecondsToClock(totalSeconds),
      totalHuman: formatSecondsToHuman(totalSeconds),
      activeDays,
      startDate: startKey,
      endDate: endKey,
   };
}

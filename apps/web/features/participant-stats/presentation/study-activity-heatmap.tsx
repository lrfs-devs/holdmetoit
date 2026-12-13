"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import type { StudyActivityDay } from "../domain/global-profile.types";
import {
   buildStudyHeatmapGrid,
   HEATMAP_WEEKS_COUNT,
   type HeatmapIntensityLevel,
   type StudyHeatmapCell,
} from "../domain/study-heatmap";

export interface StudyActivityHeatmapProps {
   studyActivity?: StudyActivityDay[];
   referenceDate?: Date;
}

const LEVEL_CLASSES: Record<HeatmapIntensityLevel, string> = {
   0: "bg-surface-nested border-border-subtle hover:border-border-strong",
   1: "bg-feedback-success-bg border-feedback-success/25 hover:border-feedback-success/60",
   2: "bg-feedback-success/45 border-feedback-success/40 hover:border-feedback-success/80",
   3: "bg-feedback-success/75 border-feedback-success/60 hover:border-feedback-success-text/80",
   4: "bg-feedback-success border-feedback-success-text/40 hover:border-feedback-success-text",
};

const WEEKDAY_LABELS = ["", "Mon", "", "Wed", "", "Fri", ""];

interface ActiveTooltipState {
   cell: StudyHeatmapCell;
   left: number;
   top: number;
}

/**
 * GitHub-style 53-week daily study activity heatmap for the Scholar Profile Overview.
 * Displays floating day-level study duration on hover, focus, or tap.
 */
export function StudyActivityHeatmap({
   studyActivity = [],
   referenceDate,
}: StudyActivityHeatmapProps) {
   const cardRef = useRef<HTMLDivElement | null>(null);
   const scrollRef = useRef<HTMLDivElement | null>(null);
   const [activeTooltip, setActiveTooltip] =
      useState<ActiveTooltipState | null>(null);

   const grid = useMemo(
      () => buildStudyHeatmapGrid(studyActivity, referenceDate),
      [studyActivity, referenceDate]
   );

   // On narrow viewports where the grid scrolls horizontally, start at the latest weeks.
   useEffect(() => {
      const container = scrollRef.current;
      if (container && container.scrollWidth > container.clientWidth) {
         container.scrollLeft = container.scrollWidth;
      }
   }, [grid.endDate]);

   const showCellTooltip = (cell: StudyHeatmapCell, target: HTMLElement) => {
      const cardEl = cardRef.current;
      if (!cardEl) {
         setActiveTooltip({ cell, left: 0, top: 0 });
         return;
      }

      const cardRect = cardEl.getBoundingClientRect();
      const cellRect = target.getBoundingClientRect();
      const rawLeft = cellRect.left - cardRect.left + cellRect.width / 2;
      const clampedLeft =
         cardRect.width > 192
            ? Math.min(Math.max(rawLeft, 96), cardRect.width - 96)
            : rawLeft;
      const top = cellRect.top - cardRect.top - 8;

      setActiveTooltip({ cell, left: clampedLeft, top });
   };

   return (
      <section
         ref={cardRef}
         className="relative rounded-3xl border border-border-default bg-surface-primary p-5 sm:p-6 shadow-md space-y-4"
         data-testid="study-activity-heatmap"
         aria-label="Daily Study Activity Heatmap"
      >
         {/* Floating Tooltip anchored to outer card so overflow-x-auto never clips it */}
         {activeTooltip && (
            <div
               role="tooltip"
               data-testid="study-heatmap-tooltip"
               className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full rounded-xl border border-border-strong bg-surface-elevated px-3 py-1.5 shadow-xl whitespace-nowrap"
               style={{
                  left: `${activeTooltip.left}px`,
                  top: `${activeTooltip.top}px`,
               }}
            >
               <p className="text-xs font-bold text-white font-sans-tabular">
                  {activeTooltip.cell.summaryText}
               </p>
               <p className="text-label text-text-tertiary">
                  {activeTooltip.cell.dateFormatted}
               </p>
            </div>
         )}

         {/* Header */}
         <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
               <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <CalendarDays className="h-4 w-4 text-feedback-success shrink-0" />
                  <span>Study Activity</span>
               </h2>
               <p
                  className="text-xs text-text-tertiary font-sans-tabular"
                  data-testid="study-heatmap-summary"
               >
                  {grid.totalSeconds > 0 ? (
                     <>
                        <span className="font-semibold text-text-secondary">
                           {grid.totalHuman}
                        </span>{" "}
                        logged across{" "}
                        <span className="font-semibold text-text-secondary">
                           {grid.activeDays}
                        </span>{" "}
                        active {grid.activeDays === 1 ? "day" : "days"} in the
                        last 12 months
                     </>
                  ) : (
                     "No study activity recorded in the last 12 months"
                  )}
               </p>
            </div>

            {/* Legend */}
            <div
               className="flex items-center gap-1.5 text-label text-text-tertiary shrink-0"
               aria-label="Study intensity scale"
            >
               <span>Less</span>
               {([0, 1, 2, 3, 4] as HeatmapIntensityLevel[]).map((level) => (
                  <span
                     key={level}
                     className={`h-3 w-3 rounded-xs border ${LEVEL_CLASSES[level]}`}
                     aria-hidden="true"
                  />
               ))}
               <span>More</span>
            </div>
         </div>

         {/* Scrollable 53-Week Grid */}
         <div
            ref={scrollRef}
            className="overflow-x-auto pb-1"
            onMouseLeave={() => setActiveTooltip(null)}
         >
            <div className="inline-flex flex-col gap-1.5 min-w-max">
               {/* Month Headers */}
               <div className="flex items-center gap-2">
                  <div className="w-7 shrink-0" aria-hidden="true" />
                  <div
                     className="grid gap-1 text-label text-text-tertiary leading-none h-3.5 items-center"
                     style={{
                        gridTemplateColumns: `repeat(${HEATMAP_WEEKS_COUNT}, 0.75rem)`,
                     }}
                  >
                     {grid.monthLabels.map((month) => (
                        <span
                           key={`${month.weekIndex}-${month.label}`}
                           className="whitespace-nowrap"
                           style={{ gridColumnStart: month.weekIndex + 1 }}
                        >
                           {month.label}
                        </span>
                     ))}
                  </div>
               </div>

               {/* Weekday Axis + Week Columns */}
               <div className="flex items-start gap-2">
                  <div
                     className="grid grid-rows-7 gap-1 w-7 shrink-0 text-label text-text-tertiary text-right pr-1"
                     aria-hidden="true"
                  >
                     {WEEKDAY_LABELS.map((label, idx) => (
                        <span
                           key={idx}
                           className="h-3 leading-none flex items-center justify-end"
                        >
                           {label}
                        </span>
                     ))}
                  </div>

                  <div
                     className="grid gap-1"
                     style={{
                        gridTemplateColumns: `repeat(${HEATMAP_WEEKS_COUNT}, 0.75rem)`,
                     }}
                     role="grid"
                     aria-label="Daily study heatmap"
                  >
                     {grid.weeks.map((week, weekIdx) => (
                        <div
                           key={weekIdx}
                           className="grid grid-rows-7 gap-1"
                           role="row"
                        >
                           {week.map((cell, dayIdx) => {
                              if (!cell) {
                                 return (
                                    <span
                                       key={`empty-${weekIdx}-${dayIdx}`}
                                       className="h-3 w-3"
                                       aria-hidden="true"
                                    />
                                 );
                              }

                              const isSelected =
                                 activeTooltip?.cell.date === cell.date;

                              return (
                                 <button
                                    key={cell.date}
                                    type="button"
                                    data-testid={`heatmap-cell-${cell.date}`}
                                    data-date={cell.date}
                                    data-level={cell.level}
                                    aria-label={cell.ariaLabel}
                                    onMouseEnter={(e) =>
                                       showCellTooltip(cell, e.currentTarget)
                                    }
                                    onFocus={(e) =>
                                       showCellTooltip(cell, e.currentTarget)
                                    }
                                    onClick={(e) =>
                                       showCellTooltip(cell, e.currentTarget)
                                    }
                                    onBlur={() => setActiveTooltip(null)}
                                    className={`h-3 w-3 rounded-xs border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus ${
                                       LEVEL_CLASSES[cell.level]
                                    } ${
                                       isSelected
                                          ? "ring-1 ring-border-focus"
                                          : ""
                                    }`}
                                 />
                              );
                           })}
                        </div>
                     ))}
                  </div>
               </div>
            </div>
         </div>
      </section>
   );
}

import {
   formatHeatmapDate,
   getHeatmapIntensityLevel,
} from "@/features/participant-stats/domain/study-heatmap";
import { formatSecondsToClock } from "@/features/study-logs/domain/duration";
import type { Day } from "./annual.types";
import type { Month } from "./scene.types";

// Calendar months start on Sunday. Pad only the two partial boundary months.
export function calendar(days: Day[], bestDate: string): Month[] {
   const dated = new Map(days.map((d) => [d.date, d]));
   const start = new Date(days[0].date);
   const year = start.getUTCFullYear();
   const end = new Date(days.at(-1)!.date).getUTCMonth();
   const months: Month[] = [];
   const origin = Date.UTC(year, start.getUTCMonth(), 1);
   for (let m = start.getUTCMonth(); m <= end; m++) {
      const first = new Date(Date.UTC(year, m, 1));
      const cells = Array.from(
         { length: new Date(Date.UTC(year, m + 1, 0)).getUTCDate() },
         (_, i) => {
            const ms = Date.UTC(year, m, i + 1);
            const key = new Date(ms).toISOString().slice(0, 10);
            const day = dated.get(key);
            const level = !day
               ? "outside"
               : day.state === "leave"
                 ? "leave"
                 : getHeatmapIntensityLevel(day.seconds);
            const label = !day
               ? "Outside coverage"
               : day.state === "leave"
                 ? "Leave"
                 : day.seconds
                   ? formatSecondsToClock(day.seconds)
                   : "No log";
            return {
               day: i + 1,
               column: Math.floor((first.getUTCDay() + i) / 7),
               row: (first.getUTCDay() + i) % 7,
               week: Math.floor(
                  ((ms - origin) / 86400000 + new Date(origin).getUTCDay()) / 7
               ),
               level,
               best: key === bestDate,
               description: formatHeatmapDate(key) + " · " + label,
            } as const;
         }
      );
      months.push({
         label: formatHeatmapDate(first.toISOString().slice(0, 10)).split(
            " "
         )[0],
         cells,
      });
   }
   return months;
}

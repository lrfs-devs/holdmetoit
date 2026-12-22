import { formatHeatmapDate } from "@/features/participant-stats/domain/study-heatmap";
import type { Day } from "./annual.types";

const weekdays = [
   "Monday",
   "Tuesday",
   "Wednesday",
   "Thursday",
   "Friday",
   "Saturday",
   "Sunday",
];

// Edition days are already chronological and deduplicated across challenges.
export function reflections(days: Day[], streak: number) {
   const counts = weekdays.map(() => 0);
   const crossings = new Map<string, number>();
   const thresholds = [
      1, 5, 10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500,
      2000, 3000, 4000, 5000, 7500,
   ];
   let total = 0,
      next = 0,
      active = 0;
   for (const { date, seconds } of days) {
      if (seconds <= 0) continue;
      active++;
      counts[(new Date(date).getUTCDay() + 6) % 7]++;
      total += seconds;
      while (next < thresholds.length && total >= thresholds[next] * 3600) {
         crossings.set(date, thresholds[next++]);
      }
   }
   const reached = [...crossings];
   const milestones =
      reached.length < 2
         ? []
         : [
              ...new Set([
                 0,
                 Math.floor(reached.length / 2),
                 reached.length - 1,
              ]),
           ].map((i) => {
              const [date, hours] = reached[i];
              return {
                 value: hours === 1 ? "1 hour" : hours + " hours",
                 label: formatHeatmapDate(date).split(",")[0],
              };
           });
   const peak = Math.max(...counts);
   const unique = counts.filter((n) => n === peak).length === 1;
   const rhythm =
      peak < 2
         ? null
         : {
              caption: unique
                 ? "You logged " +
                   peak +
                   " " +
                   weekdays[counts.indexOf(peak)] +
                   "s"
                 : "Study days by weekday",
              bars: counts.map((count, i) => ({
                 label: weekdays[i].slice(0, 3),
                 count,
                 ratio: count / peak,
              })),
           };
   const closing =
      active === 1
         ? "Your first day here is worth remembering."
         : streak >= 7
           ? "You showed up every day for a whole week."
           : unique && peak >= 3
             ? "You kept coming back on " +
               weekdays[counts.indexOf(peak)] +
               "s."
             : active >= 10
               ? "One study day at a time, you built a routine."
               : "You came back after day one. That counts.";
   return { milestones, rhythm, closing };
}

import type { Day, MemberFactsV1 } from "./annual.types";

// A strict improvement keeps the earliest start on ties.
export function bestSevenDays(days: readonly Day[]) {
   let rolling = 0;
   let bestWeek: MemberFactsV1["bestWeek"] = null;
   for (const [i, day] of days.entries()) {
      rolling += day.seconds;
      if (i >= 7) rolling -= days[i - 7].seconds;
      if (i >= 6 && rolling > (bestWeek?.seconds ?? 0)) {
         bestWeek = {
            start: days[i - 6].date,
            end: day.date,
            seconds: rolling,
         };
      }
   }
   return bestWeek;
}

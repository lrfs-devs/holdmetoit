import { formatSecondsToClock as clock } from "@/features/study-logs/domain/duration";
import type { MemberFactsV1 } from "./annual.types";

export const titles = [
   "Unstoppable",
   "Rising Star",
   "Metronome",
   "Marathoner",
   "Heavy Hitter",
   "Powerhouse",
   "Mainstay",
   "Weekend Warrior",
   "Limit Breaker",
   "Phoenix",
   "Three-Month Regular",
   "Steady Spark",
   "First Chapter",
   "Pathfinder",
] as const;
type Title = (typeof titles)[number];
export type Assignment = {
   version: 2;
   primary: Title;
   secondary: Title[];
   recipients: number | null;
};
type History = Pick<MemberFactsV1, "days" | "longestRun" | "totalSeconds">;
type Achievement = {
   title: Title;
   score: number;
   line: string;
   reason: string;
};
const hour = 3600;
const mean = (a: number[]) => a.reduce((n, x) => n + x, 0) / a.length;
function median(a: number[]) {
   const sorted = [...a].sort((x, y) => x - y);
   return (
      (sorted[Math.floor((a.length - 1) / 2)] +
         sorted[Math.floor(a.length / 2)]) /
      2
   );
}

// Look for a return to credited logging. A gap says nothing about studying off site.
function returnWeek(dates: number[]) {
   let best = 0;
   for (let i = 3; i < dates.length; i++) {
      if (dates[i] - dates[i - 1] < 15) continue;
      let end = i + 1;
      while (end < dates.length && dates[end] - dates[i] < 7) end++;
      best = Math.max(best, end - i);
   }
   return best;
}

export function achievements(f: History, cap: number): Achievement[] {
   const days = f.days.filter((d) => d.seconds > 0);
   const n = days.length;
   if (!n) return [];
   const a = days.map((d) => d.seconds);
   const result: Achievement[] = [];
   function add(title: Title, score: number, line: string, reason: string) {
      result.push({ title, score, line, reason });
   }
   const run = f.longestRun;
   if (run >= 14)
      add(
         "Unstoppable",
         run,
         "You kept the streak alive.",
         run + " days in a row"
      );
   if (n >= 10) {
      const gain = median(a.slice(-5)) - median(a.slice(0, 5));
      if (gain >= 5400)
         add(
            "Rising Star",
            gain,
            "You finished stronger.",
            "Median up " +
               clock(Math.floor(gain)) +
               " · first vs last 5 days logged"
         );
   }
   const daily = mean(a);
   if (n >= 7 && a.filter((x) => x === cap).length * 2 < n) {
      const variation = Math.sqrt(mean(a.map((x) => (x - daily) ** 2))) / daily;
      if (variation <= 0.35)
         add(
            "Metronome",
            1 - variation,
            "You found a steady rhythm.",
            Math.round(100 * variation) +
               "% daily variation across " +
               n +
               " days"
         );
   }
   if (f.totalSeconds >= 250 * hour)
      add(
         "Marathoner",
         f.totalSeconds,
         "You went the distance.",
         clock(f.totalSeconds) + " across " + n + " days"
      );
   const ten = a.filter((x) => x >= 10 * hour).length;
   if (ten >= 10)
      add(
         "Heavy Hitter",
         ten,
         "You made long days count.",
         ten + " days of 10 hours or more"
      );
   if (n >= 7 && daily >= 9 * hour)
      add(
         "Powerhouse",
         daily,
         "You put in the hours.",
         clock(Math.floor(daily)) + " per active day"
      );
   if (n >= 30)
      add("Mainstay", n, "You kept showing up.", n + " days with study time");
   const weekend: number[] = [],
      weekday: number[] = [];
   for (const d of days)
      ([0, 6].includes(new Date(d.date).getUTCDay()) ? weekend : weekday).push(
         d.seconds
      );
   if (weekend.length >= 3 && weekday.length >= 5) {
      const gain = mean(weekend) - mean(weekday);
      if (gain >= hour)
         add(
            "Weekend Warrior",
            gain,
            "Weekends were your time.",
            clock(Math.floor(gain)) + " more per active weekend day"
         );
   }
   const peak = Math.max(...a),
      ratio = peak / median(a);
   if (n >= 5 && peak >= 8 * hour && ratio >= 1.75)
      add(
         "Limit Breaker",
         ratio,
         "One day stood out.",
         clock(peak) + " · " + ratio.toFixed(2) + "× your median"
      );
   const back = returnWeek(days.map((d) => Date.parse(d.date) / 86400000));
   if (back >= 5)
      add(
         "Phoenix",
         back,
         "You returned to logging.",
         back + " active days in your first week back"
      );
   const months = new Map<string, number>();
   for (const d of days) {
      const key = d.date.slice(0, 7);
      months.set(key, (months.get(key) ?? 0) + 1);
   }
   const third = [...months.values()].sort((a, b) => b - a)[2];
   if (third >= 5)
      add(
         "Three-Month Regular",
         third,
         "You kept coming back.",
         third + "+ days in each of three months"
      );
   if (run >= 7 && run < 14)
      add(
         "Steady Spark",
         run,
         "One day at a time adds up.",
         run + " days in a row"
      );
   if (!result.length) {
      if (n <= 2)
         add(
            "First Chapter",
            0,
            "Your story starts here.",
            clock(f.totalSeconds) + " logged"
         );
      else
         add(
            "Pathfinder",
            0,
            "You found your own rhythm.",
            clock(peak) + " on your best day"
         );
   }
   return result;
}

export function matchesAssignment(a: Assignment, choices: Achievement[]) {
   const selected = [a.primary, ...a.secondary];
   return (
      selected.length === Math.min(3, choices.length) &&
      new Set(selected).size === selected.length &&
      selected.every((title) => choices.some((c) => c.title === title))
   );
}

// The last index of a tied score counts everyone matching or exceeding it.
// Both streak tiers compete on the same scale. Equal ranks use catalogue order.
export function assignBadges(
   members: ReadonlyMap<string, History>,
   cap: number
) {
   const candidates = new Map<string, Achievement[]>();
   const scores = new Map<Title, number[]>();
   const metric = (title: Title) =>
      title === "Steady Spark" ? "Unstoppable" : title;
   for (const [id, f] of members) {
      if (!f.totalSeconds) continue;
      const choices = achievements(f, cap);
      if (!choices.length) throw new Error("Missing credited days");
      candidates.set(id, choices);
      for (const { title, score } of choices) {
         const key = metric(title);
         const values = scores.get(key) ?? [];
         values.push(score);
         scores.set(key, values);
      }
   }
   const ranks = new Map<Title, Map<number, number>>();
   for (const [key, values] of scores) {
      ranks.set(
         key,
         new Map(values.sort((a, b) => b - a).map((score, i) => [score, i + 1]))
      );
   }
   const rank = (c: Achievement) => ranks.get(metric(c.title))!.get(c.score)!;
   const assigned = new Map<string, Assignment>();
   const counts = new Map<Title, number>();
   for (const [id, choices] of candidates) {
      choices.sort(
         (a, b) =>
            rank(a) - rank(b) ||
            titles.indexOf(a.title) - titles.indexOf(b.title)
      );
      const primary = choices[0].title;
      counts.set(primary, (counts.get(primary) ?? 0) + 1);
      assigned.set(id, {
         version: 2,
         primary,
         secondary: choices.slice(1, 3).map((c) => c.title),
         recipients: null,
      });
   }
   if (assigned.size >= 3)
      for (const badge of assigned.values())
         badge.recipients = counts.get(badge.primary)!;
   return assigned;
}

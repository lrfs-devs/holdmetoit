import { formatHeatmapDate } from "@/features/participant-stats/domain/study-heatmap";
import { formatSecondsToClock } from "@/features/study-logs/domain/duration";
import type { WrappedMascotMood } from "@/features/wrapped/domain/wrapped-mascot.types";
import type { StoryPayload } from "./replay";

export type Badge = {
   title:
      | "First Chapter"
      | "Comeback Kid"
      | "Steady Spark"
      | "Goal Getter"
      | "Study Buddy"
      | "Pathfinder";
   line: string;
   reason: string;
   mood: WrappedMascotMood;
};
export function personality(f: StoryPayload["facts"]): Badge | null {
   const first = f.days.find((d) => d.state === "credited");
   if (!f.totalSeconds || !f.activeDays || !first || !f.bestDay) return null;
   if (f.activeDays <= 2)
      return {
         title: "First Chapter",
         line: "This is where your story starts.",
         reason: "First log · " + formatHeatmapDate(first.date),
         mood: "shy",
      };
   if (f.recoveryCount >= 2)
      return {
         title: "Comeback Kid",
         line: "You found a way back on pace.",
         reason: f.recoveryCount + " challenges with a comeback",
         mood: "hyped",
      };
   if (f.longestRun >= 7)
      return {
         title: "Steady Spark",
         line: "One day at a time adds up.",
         reason: f.longestRun + " days logged in a row",
         mood: "proud",
      };
   if (f.targetsMet >= 3)
      return {
         title: "Goal Getter",
         line: "You followed through.",
         reason: f.targetsMet + " targets reached",
         mood: "proud",
      };
   const shared = f.partners.reduce(
      (max, p) => Math.max(max, p.sharedCount),
      0
   );
   if (shared >= 3)
      return {
         title: "Study Buddy",
         line: "You made it a team effort.",
         reason: shared + " challenges with the same teammate",
         mood: "hover",
      };
   return {
      title: "Pathfinder",
      line: "You found your own rhythm.",
      reason:
         formatHeatmapDate(f.bestDay.date) +
         " · " +
         formatSecondsToClock(f.bestDay.seconds),
      mood: "idle",
   };
}

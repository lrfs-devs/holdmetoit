import { formatHeatmapDate } from "@/features/participant-stats/domain/study-heatmap";
import { formatSecondsToClock } from "@/features/study-logs/domain/duration";
import type { StoryPayload } from "./replay";
import { achievements, type Assignment } from "./achievements";

export type Badge = {
   title:
      | Assignment["primary"]
      | "Comeback Kid"
      | "Goal Getter"
      | "Study Buddy"
      | "Double Take";
   line: string;
   reason: string;
   secondary?: { title: Assignment["primary"]; line: string; reason: string }[];
   share?: string;
};

export function editionPersonality(
   f: StoryPayload["facts"],
   cap: number,
   members?: number
): Badge | null {
   if (!f.totalSeconds || !f.activeDays || !f.bestDay) return null;
   const badge = f.badge;
   if (!badge) return personality(f);
   const choices = achievements(f, cap);
   const primary = choices.find((c) => c.title === badge.primary);
   if (!primary) return null;
   const count = badge.recipients;
   return {
      title: primary.title,
      line: primary.line,
      reason: primary.reason,
      secondary: badge.secondary.flatMap((title) => {
         const match = choices.find((c) => c.title === title);
         return match
            ? [{ title, line: match.line, reason: match.reason }]
            : [];
      }),
      share:
         members && members >= 3 && count && count <= members
            ? count === 1
               ? "Only you got this primary title"
               : "Primary title for " + count + " of " + members + " members"
            : undefined,
   };
}

// Read-only compatibility with snapshots generated before cohort ranking.
export function personality(f: StoryPayload["facts"]): Badge | null {
   const first = f.days.find((d) => d.state === "credited");
   if (!f.totalSeconds || !f.activeDays || !first || !f.bestDay) return null;
   if (f.activeDays <= 2)
      return {
         title: "First Chapter",
         line: "This is where your story starts.",
         reason: "First log · " + formatHeatmapDate(first.date),
      };
   if (f.recoveryCount >= 2)
      return {
         title: "Comeback Kid",
         line: "You found a way back on pace.",
         reason: f.recoveryCount + " challenges with a comeback",
      };
   const active = f.days.filter((d) => d.seconds > 0);
   const weekend = active.reduce(
      (sum, d) =>
         sum + ([0, 6].includes(new Date(d.date).getUTCDay()) ? d.seconds : 0),
      0
   );
   if (f.activeDays >= 4 && weekend * 5 >= f.totalSeconds * 3)
      return {
         title: "Weekend Warrior",
         line: "You made weekends count.",
         reason: formatSecondsToClock(weekend) + " logged on weekends",
      };
   const ties = active.filter((d) => d.seconds === f.bestDay?.seconds);
   if (ties.length >= 2)
      return {
         title: "Double Take",
         line: "You matched your best day.",
         reason:
            ties.length + " days at " + formatSecondsToClock(f.bestDay.seconds),
      };
   if (new Set(active.map((d) => d.date.slice(0, 7))).size >= 3)
      return {
         title: "Three-Month Regular",
         line: "You kept coming back.",
         reason: "Study time in three months",
      };
   if (f.longestRun >= 7)
      return {
         title: "Steady Spark",
         line: "One day at a time adds up.",
         reason: f.longestRun + " days logged in a row",
      };
   if (f.targetsMet >= 3)
      return {
         title: "Goal Getter",
         line: "You followed through.",
         reason: f.targetsMet + " targets reached",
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
      };
   return {
      title: "Pathfinder",
      line: "You found your own rhythm.",
      reason:
         formatHeatmapDate(f.bestDay.date) +
         " · " +
         formatSecondsToClock(f.bestDay.seconds),
   };
}

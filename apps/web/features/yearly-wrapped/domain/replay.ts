import { bestSevenDays } from "./best-week";
import type { Assignment } from "./achievements";
import type { CommunityV1, EditionConfig, MemberFactsV1 } from "./annual.types";

export type PartnerCard = {
   sharedCount: number;
   name?: string;
   avatar?: string;
};
export type FrozenFacts = Omit<MemberFactsV1, "partners"> & {
   badge?: Assignment;
};
export type StoryPayload = {
   edition: EditionConfig;
   revision: number;
   ownerName: string;
   ownerImage?: string | null;
   portrait?: string;
   facts: FrozenFacts & { partners: PartnerCard[] };
   community: CommunityV1 | null;
};
export type ReadResult<T> =
   { kind: "ready"; data: T } | { kind: "empty" | "unavailable" | "retry" };
export type YearEntry = { year: number; through: string; revision: number };

export function reconciles(f: FrozenFacts, c: EditionConfig) {
   const dates = f.days;
   const peak = bestSevenDays(dates);
   const events = new Set(f.events.map((e) => e.key));
   const recovery = f.bestRecovery;
   return (
      dates[0].date >= c.coverageStart &&
      dates[dates.length - 1].date === c.through &&
      dates.every(
         (d, i) =>
            d.seconds <= c.dailyCapSeconds &&
            d.seconds > 0 === (d.state === "credited") &&
            (!i ||
               Date.parse(d.date) - Date.parse(dates[i - 1].date) === 86400000)
      ) &&
      dates.reduce((sum, d) => sum + d.seconds, 0) === f.totalSeconds &&
      dates.filter((d) => d.seconds > 0).length === f.activeDays &&
      f.longestRun <= f.activeDays &&
      dates.some(
         (d) =>
            d.date === f.bestDay?.date &&
            d.seconds === f.bestDay.seconds &&
            d.state === "credited" &&
            f.bestDay.state === "credited"
      ) &&
      f.bestWeek?.start === peak?.start &&
      f.bestWeek?.end === peak?.end &&
      f.bestWeek?.seconds === peak?.seconds &&
      events.size === f.events.length &&
      f.events.every(
         (e) =>
            e.start <= e.end &&
            (!e.tasks || e.tasks.done <= e.tasks.total) &&
            (e.result !== "locked" ||
               (e.start >= c.coverageStart && e.end <= c.through))
      ) &&
      f.events.filter((e) => e.targetMet).length === f.targetsMet &&
      Boolean(recovery) === f.recoveryCount > 0 &&
      (!recovery ||
         (events.has(recovery.challengeKey) &&
            recovery.points.every(
               (p) => p.date >= c.coverageStart && p.date <= c.through
            ) &&
            recovery.points.some((p) => p.date === recovery.gapDate)))
   );
}

// Challenge IDs are evidence, not public scene keys. Keep the recovery link intact.
export function displayFacts(
   f: FrozenFacts,
   partners: PartnerCard[]
): StoryPayload["facts"] {
   const keys = new Map(f.events.map((e, i) => [e.key, "event-" + (i + 1)]));
   return {
      ...f,
      events: f.events.map((e) => ({ ...e, key: keys.get(e.key)! })),
      bestRecovery: f.bestRecovery
         ? {
              ...f.bestRecovery,
              challengeKey: keys.get(f.bestRecovery.challengeKey)!,
           }
         : null,
      partners,
   };
}

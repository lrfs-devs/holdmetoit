import { bestSevenDays } from "./best-week";
import type { Assignment } from "./achievements";
import type { CommunityV1, EditionConfig, MemberFactsV1 } from "./annual.types";

export type PartnerCard = {
   sharedCount: number;
   buddyDays?: number;
   name?: string;
   avatar?: string;
};
export function socialLeaders(partners: PartnerCard[]) {
   const high = partners.reduce((n, p) => Math.max(n, p.sharedCount), 0);
   const teammates = partners
      .filter((p) => p.sharedCount === high)
      .sort((a, b) => Number(!a.name?.trim()) - Number(!b.name?.trim()));
   const buddies = partners.filter((p) => p.buddyDays);
   const visibleBuddies = buddies.filter((p) => p.name?.trim()).slice(0, 3);
   return { high, teammates, buddies, visibleBuddies };
}

export type FrozenFacts = Omit<MemberFactsV1, "partners"> & {
   badge?: Assignment;
};
export type StoryPayload = {
   edition: EditionConfig;
   revision: number;
   ownerName: string;
   ownerImage?: string | null;
   portrait?: string;
   facts: Omit<FrozenFacts, "social"> & { partners: PartnerCard[] };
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

// Older editions only allowed verified standings. New editions explicitly
// record which finished events had teammates in the cutoff roster.
export function validPeerEvidence(
   f: FrozenFacts,
   peers: { position: number; sharedEventKeys: string[] }[]
) {
   const keys = new Set(peers.flatMap((p) => p.sharedEventKeys));
   if (
      peers.some(
         (p, i) =>
            p.position !== i ||
            !p.sharedEventKeys.length ||
            new Set(p.sharedEventKeys).size !== p.sharedEventKeys.length
      )
   )
      return false;
   const results = new Map(f.events.map((e) => [e.key, e.result]));
   if (!f.social)
      return [...keys].every((key) => results.get(key) === "locked");
   const { eventKeys, buddy } = f.social;
   return (
      keys.size === eventKeys.length &&
      eventKeys.every(
         (key, i) =>
            keys.has(key) &&
            (!i || key > eventKeys[i - 1]) &&
            (results.get(key) === "locked" || results.get(key) === "unknown")
      ) &&
      (!buddy ||
         (buddy.days <= f.activeDays &&
            buddy.positions.every(
               (n, i) => n < peers.length && (!i || n > buddy.positions[i - 1])
            )))
   );
}

// Challenge IDs are evidence, not public scene keys. Keep the recovery link intact.
export function displayFacts(
   f: FrozenFacts,
   partners: PartnerCard[]
): StoryPayload["facts"] {
   const { social, ...personal } = f;
   const buddy = social?.buddy;
   const winners = new Set(buddy?.positions);
   const keys = new Map(f.events.map((e, i) => [e.key, "event-" + (i + 1)]));
   return {
      ...personal,
      events: f.events.map((e) => ({ ...e, key: keys.get(e.key)! })),
      bestRecovery: f.bestRecovery
         ? {
              ...f.bestRecovery,
              challengeKey: keys.get(f.bestRecovery.challengeKey)!,
           }
         : null,
      partners: partners.map((p, i) =>
         buddy && winners.has(i) ? { ...p, buddyDays: buddy.days } : p
      ),
   };
}

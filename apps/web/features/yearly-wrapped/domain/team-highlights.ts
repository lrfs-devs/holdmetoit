import { resolveWinningTeamIds } from "@/features/accountability/domain/punishment";
import { aggregateTeamScores } from "@/features/leaderboard/domain/leaderboard";
import type {
   ChallengeFact,
   EventInput,
   MemberFactsV1,
   ParticipantInput,
} from "./annual.types";
import { byKey, instant } from "./edition";

export function teamHighlights(
   event: EventInput,
   scores: ReadonlyMap<string, number>
): (p: ParticipantInput) => ChallengeFact["team"] {
   if (event.format === "SOLOS") return () => "none";
   if (!event.rosterVerifiedAtLock || scores.size !== event.participants.length)
      return () => null;
   const valid = new Set(event.teamIds);
   const entries = [];
   for (const p of event.participants) {
      if (!p.teamId || !valid.has(p.teamId)) continue;
      const loggedSeconds = scores.get(p.memberRef);
      if (loggedSeconds == null) throw new Error("Incomplete team context");
      entries.push({ teamId: p.teamId, loggedSeconds });
   }
   const winners = resolveWinningTeamIds(
      aggregateTeamScores(
         event.teamIds.map((id) => ({ id })),
         entries
      )
   );
   return (p) => {
      if (p.isWithdrawn) return null;
      if (p.teamId === null) return "none";
      if (!valid.has(p.teamId)) return null;
      return !winners.includes(p.teamId)
         ? "other"
         : winners.length > 1
           ? "shared-first"
           : "won";
   };
}

export const MIN_BUDDY_DAYS = 3;
export type SharedHistory = Map<
   string,
   { events: Set<string>; dates: Set<string> }
>;

// A saved roster can establish a pairing even when later edits prevent a
// lock-time verdict. Intersect within the event before combining across events.
export function snapshotTeams(
   event: EventInput,
   lock: number | null,
   start: string,
   end: string
) {
   const teams = new Map<string, Map<string, Set<string>>>();
   if (lock === null || event.format === "SOLOS") return teams;
   for (const id of event.teamIds) teams.set(id, new Map());
   for (const p of event.participants) {
      if (!p.teamId || p.isWithdrawn || instant(p.enrolledAt) > lock) continue;
      const team = teams.get(p.teamId);
      if (!team) continue;
      team.set(
         p.memberRef,
         new Set(
            p.logs
               .filter(
                  (l) =>
                     !l.isLeave &&
                     l.seconds > 0 &&
                     l.date >= start &&
                     l.date <= end
               )
               .map((l) => l.date)
         )
      );
   }
   return teams;
}

export function recordPartners(
   shared: SharedHistory,
   p: ParticipantInput,
   eventKey: string,
   team: Map<string, Set<string>> | undefined
) {
   if (!team) return;
   const own = team.get(p.memberRef);
   if (!own) return;
   for (const [id, dates] of team) {
      if (id === p.memberRef) continue;
      const pair = shared.get(id) ?? {
         events: new Set<string>(),
         dates: new Set<string>(),
      };
      pair.events.add(eventKey);
      for (const date of own) if (dates.has(date)) pair.dates.add(date);
      shared.set(id, pair);
   }
}

export function rankedPartners(
   shared: SharedHistory
): Pick<MemberFactsV1, "partners" | "social"> {
   const partners = Array.from(shared, ([memberRef, pair]) => ({
      memberRef,
      sharedEventKeys: Array.from(pair.events).sort(),
   })).sort(
      (a, b) =>
         b.sharedEventKeys.length - a.sharedEventKeys.length ||
         byKey(a.memberRef, b.memberRef)
   );
   if (!partners.length) return { partners };
   const counts = partners.map((p) => shared.get(p.memberRef)!.dates.size);
   const days = Math.max(...counts);
   const positions = counts.flatMap((n, i) => (n === days ? [i] : []));
   return {
      partners,
      social: {
         eventKeys: [
            ...new Set(partners.flatMap((p) => p.sharedEventKeys)),
         ].sort(),
         buddy: days >= MIN_BUDDY_DAYS ? { days, positions } : null,
      },
   };
}

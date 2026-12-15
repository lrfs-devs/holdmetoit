import { resolveWinningTeamIds } from "@/features/accountability/domain/punishment";
import { aggregateTeamScores } from "@/features/leaderboard/domain/leaderboard";
import type {
   ChallengeFact,
   EventInput,
   MemberFactsV1,
   ParticipantInput,
} from "./annual.types";
import { byKey } from "./edition";

export function teamHighlights(
   event: EventInput,
   scores: ReadonlyMap<string, number>
) {
   if (!event.rosterVerifiedAtLock || scores.size !== event.participants.length)
      return (): { team: ChallengeFact["team"]; partners: string[] } => ({
         team: event.format === "SOLOS" ? "none" : null,
         partners: [],
      });
   const valid = new Set(event.teamIds);
   const peers = new Map<string, string[]>();
   const entries = [];
   for (const p of event.participants) {
      if (!p.teamId || !valid.has(p.teamId)) continue;
      const loggedSeconds = scores.get(p.memberRef);
      if (loggedSeconds == null) throw new Error("Incomplete team context");
      entries.push({ teamId: p.teamId, loggedSeconds });
      if (!p.isWithdrawn) {
         const group = peers.get(p.teamId) ?? [];
         group.push(p.memberRef);
         peers.set(p.teamId, group);
      }
   }
   const winners = resolveWinningTeamIds(
      aggregateTeamScores(
         event.teamIds.map((id) => ({ id })),
         entries
      )
   );
   return (
      p: ParticipantInput
   ): { team: ChallengeFact["team"]; partners: string[] } => {
      if (p.isWithdrawn) return { team: null, partners: [] };
      if (event.format === "SOLOS" || p.teamId === null)
         return { team: "none", partners: [] };
      if (!valid.has(p.teamId)) return { team: null, partners: [] };
      return {
         team: !winners.includes(p.teamId)
            ? "other"
            : winners.length > 1
              ? "shared-first"
              : "won",
         partners: (peers.get(p.teamId) ?? []).filter(
            (id) => id !== p.memberRef
         ),
      };
   };
}

export function rankedPartners(
   shared: Map<string, Set<string>>
): MemberFactsV1["partners"] {
   return Array.from(shared, ([memberRef, keys]) => ({
      memberRef,
      sharedEventKeys: Array.from(keys).sort(),
   })).sort(
      (a, b) =>
         b.sharedEventKeys.length - a.sharedEventKeys.length ||
         byKey(a.memberRef, b.memberRef)
   );
}

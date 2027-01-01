import type { CommunityV1, MemberFactsV1 } from "./annual.types";
import { requireInteger } from "./edition";

export function communityFacts(
   members: ReadonlyMap<string, MemberFactsV1>
): CommunityV1 {
   let totalSeconds = 0,
      activeMembers = 0;
   for (const member of members.values()) {
      const sum = member.days.reduce(
         (n, day) => n + requireInteger(day.seconds),
         0
      );
      if (sum !== member.totalSeconds)
         throw new Error("Member total did not reconcile");
      if (sum > 0) activeMembers++;
      totalSeconds = requireInteger(totalSeconds + sum);
   }
   return { totalSeconds, activeMembers };
}

// A viewer can subtract their own time. Never release another member's total this way.
export function visibleCommunity(community: CommunityV1): CommunityV1 | null {
   return community.activeMembers >= 3 ? community : null;
}

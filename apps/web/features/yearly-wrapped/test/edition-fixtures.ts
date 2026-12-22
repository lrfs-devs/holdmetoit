import { buildAnnualReport } from "../domain/annual-facts";
import { assignBadges } from "../domain/achievements";
import {
   BACKUP_OBJECT,
   type readAnnualSource,
} from "../data/annual-source.repository";
import { CUTOFF_EXCLUSIVE } from "../domain/edition";
import {
   displayFacts,
   type StoryPayload,
   type ReadResult,
} from "../domain/replay";
import { visibleCommunity } from "../domain/community-facts";
import {
   config,
   comeback,
   longHistory,
   oneDay,
   repeatedPartners,
   ownerProfile,
   log,
   HOUR,
} from "./fixtures";

function fullHistory() {
   const teams = repeatedPartners();
   for (const event of teams) {
      const [a, b] = event.participants;
      for (const day of ["2026-12-09", "2026-12-10"]) {
         a.logs.push(log(day, HOUR));
         b.logs[0].seconds -= HOUR;
         b.logs.push(log(day, HOUR));
      }
   }
   return [...longHistory(), comeback(), ...teams];
}

export function syntheticReport(
   events = fullHistory()
): Awaited<ReturnType<typeof readAnnualSource>> {
   const participants = events.flatMap((e) => e.participants);
   return {
      config,
      source: {
         editionId: "2026-v1",
         sourceId: BACKUP_OBJECT,
         asOfExclusive: CUTOFF_EXCLUSIVE,
         backupStartedAt: "2026-12-13T00:00:00.000Z",
         weeklyTaskHistoryComplete: false,
         rows: {
            challenges: events.length,
            participants: participants.length,
            logs: participants.flatMap((p) => p.logs).length,
            teams: events.flatMap((e) => e.teamIds).length,
            tasks: 0,
            punishments: participants.filter((p) => p.punishment).length,
         },
      },
      ...buildAnnualReport(config, events),
   };
}

export function storyFixture(
   variant: "full" | "sparse" | "anonymous" | "unavailable"
): ReadResult<StoryPayload> {
   if (variant === "unavailable") return { kind: "unavailable" };
   const report = syntheticReport(
      variant === "sparse" ? [oneDay()] : undefined
   );
   const { partners, ...facts } = report.members.get("A")!;
   return {
      kind: "ready",
      data: {
         edition: config,
         revision: 1,
         ownerName: ownerProfile.displayName,
         ownerImage: ownerProfile.image,
         community: visibleCommunity(report.community),
         facts: displayFacts(
            {
               ...facts,
               badge: assignBadges(report.members, config.dailyCapSeconds).get(
                  "A"
               ),
            },
            partners.map((p) =>
               variant === "anonymous"
                  ? { sharedCount: p.sharedEventKeys.length }
                  : { name: "Sky", sharedCount: p.sharedEventKeys.length }
            )
         ),
      },
   };
}

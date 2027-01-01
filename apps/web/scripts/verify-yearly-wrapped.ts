import {
   BACKUP_OBJECT,
   readAnnualSource,
} from "../features/yearly-wrapped/data/annual-source.repository";
import { visibleCommunity } from "../features/yearly-wrapped/domain/community-facts";
import { CUTOFF_EXCLUSIVE } from "../features/yearly-wrapped/domain/edition";

// Operator diagnostic only. Never print a URL, a member map, or a Prisma exception.
async function verify() {
   const report = await readAnnualSource(
      process.env.WRAPPED_SNAPSHOT_URL ?? "",
      {
         sourceId: BACKUP_OBJECT,
         asOfExclusive: CUTOFF_EXCLUSIVE,
         backupStartedAt: process.env.WRAPPED_BACKUP_STARTED_AT ?? "",
         coverageStart: process.env.WRAPPED_COVERAGE_START ?? "",
         dailyCapSeconds: Number(process.env.WRAPPED_DAILY_CAP_SECONDS),
         weeklyTaskHistoryComplete:
            process.env.WRAPPED_VERIFIED_TASKS === "true",
      }
   );
   const owners = [...report.members.values()].filter(
      (m) => m.totalSeconds > 0
   );
   console.log(
      JSON.stringify(
         {
            source: report.source,
            config: report.config,
            members: report.members.size,
            community: visibleCommunity(report.community),
            social: {
               withTeammates: owners.filter((m) => m.partners.length).length,
               repeatTeammates: owners.filter((m) =>
                  m.partners.some((p) => p.sharedEventKeys.length > 1)
               ).length,
               withStudyBuddies: owners.filter((m) => m.social?.buddy).length,
               tiedBuddies: owners.filter(
                  (m) => (m.social?.buddy?.positions.length ?? 0) > 1
               ).length,
            },
         },
         null,
         2
      )
   );
}

verify().catch(() => {
   console.error(
      "Yearly Wrapped verification failed. Check the backup, read-only restore, coverage, cap and cutoff evidence."
   );
   process.exitCode = 1;
});

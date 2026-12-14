import { createPrismaClient } from "@holdmetoit/database/client";
import type { Prisma } from "@prisma/client";
import { resolveYptSettings } from "@/features/ypt-settings/domain/ypt-settings.domain";
import { annualCollector } from "../domain/annual-facts";
import {
   CUTOFF_EXCLUSIVE,
   edition2026,
   instant,
   requireInteger,
   START_INCLUSIVE,
} from "../domain/edition";
import type { EventInput, ChallengeFact } from "../domain/annual.types";

export const BACKUP_OBJECT = "holdmetoit-wrapped-2026-12-11.sql";
export interface SnapshotEvidence {
   sourceId: typeof BACKUP_OBJECT;
   asOfExclusive: typeof CUTOFF_EXCLUSIVE;
   backupStartedAt: string;
   coverageStart: string;
   dailyCapSeconds: number;
   // Only set for a source known to retain the full linked task history.
   weeklyTaskHistoryComplete: boolean;
}

const cutoff = new Date(CUTOFF_EXCLUSIVE);
const editionLogs = {
   logDate: { gte: new Date(START_INCLUSIVE), lt: cutoff },
   createdAt: { lt: cutoff },
};
const select = {
   id: true,
   title: true,
   format: true,
   startAt: true,
   endAt: true,
   updatedAt: true,
   deletionTime: true,
   resultsLockedAt: true,
   lockedMaxCountedDailyStudySeconds: true,
   lockedCapChallengeHoursAtTarget: true,
   teams: { select: { id: true, isDeleted: true, deletionTime: true } },
   tasks: {
      where: { taskType: "WEEKLY" },
      select: { userId: true, status: true, isDeleted: true, updatedAt: true },
   },
   participants: {
      // Re-enrollment rewrites enrolledAt but retains logs. Keep those rows
      // for rejection below, while ignoring genuinely new signups.
      where: {
         OR: [
            { enrolledAt: { lt: cutoff } },
            { dailyStudyLogs: { some: editionLogs } },
         ],
      },
      select: {
         userId: true,
         teamId: true,
         targetSeconds: true,
         enrolledAt: true,
         updatedAt: true,
         isWithdrawn: true,
         withdrawalAt: true,
         status: true,
         punishmentRecords: {
            select: {
               challengeId: true,
               isPardoned: true,
               updatedAt: true,
               evaluatedAt: true,
            },
         },
         dailyStudyLogs: {
            where: { createdAt: { lt: cutoff } },
            select: {
               logDate: true,
               durationSeconds: true,
               isLeave: true,
               createdAt: true,
               updatedAt: true,
            },
         },
      },
   },
} satisfies Prisma.ChallengeSelect;
type Row = Prisma.ChallengeGetPayload<{ select: typeof select }>;

function assertBeforeCutoff(...values: (Date | null)[]) {
   if (values.some((v) => v && v >= cutoff))
      throw new Error("Source contains post-cutoff changes");
}

function taskCounts(row: Row) {
   const counts = new Map<string, ChallengeFact["tasks"]>();
   if (!row.resultsLockedAt) return counts;
   for (const task of row.tasks) {
      assertBeforeCutoff(task.updatedAt);
      if (task.updatedAt > row.resultsLockedAt) {
         counts.set(task.userId, null);
         continue;
      }
      if (task.isDeleted || counts.get(task.userId) === null) continue;
      const current = counts.get(task.userId) ?? { done: 0, total: 0 };
      current.total++;
      if (task.status === "COMPLETED") current.done++;
      counts.set(task.userId, current);
   }
   return counts;
}

function normalize(row: Row, evidence: SnapshotEvidence): EventInput {
   assertBeforeCutoff(row.updatedAt, row.resultsLockedAt, row.deletionTime);
   for (const team of row.teams) assertBeforeCutoff(team.deletionTime);
   const counts = taskCounts(row);
   return {
      key: row.id,
      title: row.title,
      format: row.format,
      isDeleted: false,
      startAt: row.startAt.toISOString(),
      endAt: row.endAt.toISOString(),
      lockedAt: row.resultsLockedAt?.toISOString() ?? null,
      lockedDailyCap: row.lockedMaxCountedDailyStudySeconds,
      capAtTarget: row.lockedCapChallengeHoursAtTarget,
      // Any later participant write may be a team reassignment. Team has no creation timestamp.
      rosterVerifiedAtLock:
         row.resultsLockedAt !== null &&
         row.updatedAt <= row.resultsLockedAt &&
         row.participants.every((p) => p.updatedAt <= row.resultsLockedAt!) &&
         row.teams.every(
            (t) => !t.deletionTime || t.deletionTime <= row.resultsLockedAt!
         ),
      teamIds: row.teams.filter((t) => !t.isDeleted).map((t) => t.id),
      participants: row.participants.map((p) => {
         assertBeforeCutoff(p.updatedAt, p.enrolledAt, p.withdrawalAt);
         const record = p.punishmentRecords.find(
            (r) => r.challengeId === row.id
         );
         if (record) assertBeforeCutoff(record.updatedAt, record.evaluatedAt);
         return {
            memberRef: p.userId,
            teamId: p.teamId,
            // A later participant write may have replaced the locked target.
            targetSeconds:
               row.resultsLockedAt && p.updatedAt <= row.resultsLockedAt
                  ? p.targetSeconds
                  : null,
            enrolledAt: p.enrolledAt.toISOString(),
            isWithdrawn: p.isWithdrawn,
            withdrawalAt: p.withdrawalAt?.toISOString() ?? null,
            excused: p.status === "EXCUSED",
            punishment: record ? { pardoned: record.isPardoned } : null,
            tasksAtLock:
               evidence.weeklyTaskHistoryComplete === true
                  ? counts.has(p.userId)
                     ? counts.get(p.userId)!
                     : { done: 0, total: 0 }
                  : null,
            logs: p.dailyStudyLogs.map((l) => {
               assertBeforeCutoff(l.createdAt, l.updatedAt);
               return {
                  date: l.logDate.toISOString().slice(0, 10),
                  seconds: l.durationSeconds,
                  isLeave: l.isLeave,
                  createdAt: l.createdAt.toISOString(),
                  updatedAt: l.updatedAt.toISOString(),
               };
            }),
         };
      }),
   };
}

// The operator attests to the restore point. A row timestamp filter alone cannot
// recover overwritten or deleted data. Never fall back to the app's connection.
export async function readAnnualSource(
   snapshotUrl: string,
   evidence: SnapshotEvidence,
   batchSize = 25
) {
   if (
      !snapshotUrl?.trim() ||
      evidence.sourceId !== BACKUP_OBJECT ||
      evidence.asOfExclusive !== CUTOFF_EXCLUSIVE ||
      instant(evidence.backupStartedAt) < cutoff.getTime()
   )
      throw new Error("Exact cutoff snapshot required");
   const url = new URL(snapshotUrl);
   if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !url.hostname ||
      url.pathname.length < 2
   )
      throw new Error("Explicit snapshot database required");
   requireInteger(batchSize, 1, 250);
   const config = edition2026(evidence.coverageStart, evidence.dailyCapSeconds);
   const db = createPrismaClient(snapshotUrl, { silent: true });
   try {
      return await db.$transaction(
         async (tx) => {
            const [source] = await tx.$queryRaw<
               { readOnly: boolean; sourceId: string | null }[]
            >`
               SELECT current_setting('transaction_read_only') = 'on' AS "readOnly",
                      current_setting('holdmetoit.wrapped_source_id', true) AS "sourceId"
            `;
            if (!source?.readOnly || source.sourceId !== evidence.sourceId)
               throw new Error("Expected the designated read-only restore");
            const settings = await tx.yptCronSettings.findUnique({
               where: { id: "default" },
               select: {
                  maxDailyStudySeconds: true,
                  maxCountedDailyStudySeconds: true,
                  updatedAt: true,
               },
            });
            if (settings) assertBeforeCutoff(settings.updatedAt);
            if (
               resolveYptSettings(settings).effective
                  .maxCountedDailyStudySeconds !== config.dailyCapSeconds
            )
               throw new Error("Captured daily cap does not match snapshot");
            const collector = annualCollector(config);
            const rows = {
               challenges: 0,
               participants: 0,
               logs: 0,
               teams: 0,
               tasks: 0,
               punishments: 0,
            };
            let after: string | undefined;
            for (;;) {
               const page: Row[] = await tx.challenge.findMany({
                  where: {
                     createdAt: { lt: cutoff },
                     OR: [
                        { isDeleted: false },
                        { deletionTime: { gte: cutoff } },
                     ],
                     id: after ? { gt: after } : undefined,
                  },
                  orderBy: { id: "asc" },
                  take: batchSize,
                  select,
               });
               for (const row of page) {
                  rows.challenges++;
                  rows.teams += row.teams.length;
                  rows.tasks += row.tasks.length;
                  rows.participants += row.participants.length;
                  for (const p of row.participants) {
                     rows.logs += p.dailyStudyLogs.length;
                     rows.punishments += p.punishmentRecords.length;
                  }
                  collector.add(normalize(row, evidence));
               }
               if (page.length < batchSize) break;
               after = page[page.length - 1].id;
            }
            return {
               config,
               source: {
                  editionId: "2026-v1",
                  sourceId: evidence.sourceId,
                  asOfExclusive: CUTOFF_EXCLUSIVE,
                  backupStartedAt: new Date(
                     evidence.backupStartedAt
                  ).toISOString(),
                  weeklyTaskHistoryComplete: evidence.weeklyTaskHistoryComplete,
                  rows,
               },
               ...collector.finish(),
            };
         },
         { isolationLevel: "RepeatableRead", timeout: 120000 }
      );
   } finally {
      await db.$disconnect();
   }
}

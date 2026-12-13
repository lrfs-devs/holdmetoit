import { beforeEach, describe, it, expect, vi } from "vitest";
import {
   BACKUP_OBJECT,
   readAnnualSource,
   type SnapshotEvidence,
} from "./annual-source.repository";
import { CUTOFF_EXCLUSIVE } from "../domain/edition";

const factory = vi.hoisted(() => vi.fn());
const db = vi.hoisted(() => ({
   $disconnect: vi.fn(),
   $transaction: vi.fn(),
   $queryRaw: vi.fn(),
   yptCronSettings: { findUnique: vi.fn() },
   challenge: { findMany: vi.fn() },
}));
vi.mock("@holdmetoit/database/client", () => ({ createPrismaClient: factory }));

const url = "postgresql://localhost/wrapped";
const evidence: SnapshotEvidence = {
   sourceId: BACKUP_OBJECT,
   asOfExclusive: CUTOFF_EXCLUSIVE,
   backupStartedAt: "2026-12-12T00:00:01.003Z",
   coverageStart: "2026-01-01",
   dailyCapSeconds: 50400,
   weeklyTaskHistoryComplete: true,
};
const start = new Date("2026-12-11");
const lock = new Date("2026-12-11T22:00:00Z");
function row(id: string) {
   return {
      id,
      title: "Study",
      format: "SOLOS",
      startAt: start,
      endAt: lock,
      updatedAt: lock,
      resultsLockedAt: lock,
      lockedMaxCountedDailyStudySeconds: 50400,
      lockedCapChallengeHoursAtTarget: true,
      teams: [],
      tasks: [
         {
            userId: "A",
            status: "COMPLETED",
            isDeleted: false,
            updatedAt: start,
         },
      ],
      participants: [
         {
            userId: "A",
            enrolledAt: start,
            updatedAt: start,
            teamId: null,
            isWithdrawn: false,
            withdrawalAt: null,
            status: "NORMAL",
            targetSeconds: 10,
            punishmentRecords: [
               {
                  challengeId: id,
                  isPardoned: true,
                  updatedAt: lock,
                  evaluatedAt: lock,
               },
            ],
            dailyStudyLogs: [
               {
                  logDate: start,
                  createdAt: start,
                  updatedAt: start,
                  durationSeconds: 10,
                  isLeave: false,
               },
            ],
         },
      ],
   };
}

beforeEach(() => {
   vi.resetAllMocks();
   factory.mockReturnValue(db);
   db.$transaction.mockImplementation((fn) => fn(db));
   db.$queryRaw.mockResolvedValue([
      { readOnly: true, sourceId: BACKUP_OBJECT },
   ]);
   db.yptCronSettings.findUnique.mockResolvedValue({
      maxCountedDailyStudySeconds: 50400,
      updatedAt: start,
   });
});
describe("December 11 UTC log snapshot", () => {
   it("uses stable whole-challenge batches and a single read-only snapshot", async () => {
      const second = row("b");
      second.tasks[0].updatedAt = new Date("2026-12-11T23:00:00Z");
      db.challenge.findMany
         .mockResolvedValueOnce([row("a")])
         .mockResolvedValueOnce([second])
         .mockResolvedValueOnce([]);
      const r = await readAnnualSource(url, evidence, 1);
      expect(factory).toHaveBeenCalledWith(url, { silent: true });
      expect(r.source.rows).toEqual({
         challenges: 2,
         participants: 2,
         teams: 0,
         punishments: 2,
         tasks: 2,
         logs: 2,
      });
      expect(r.members.size).toBe(1);
      expect(r.members.get("A")).toMatchObject({
         targetsMet: 2,
         verifiedTasksDone: 1,
         unpardonedCount: 0,
         totalSeconds: 10,
      });
      expect(r.members.get("A")?.events[1].tasks).toBeNull();
      expect(r.community).toEqual({ activeMembers: 1, totalSeconds: 10 });
      expect(db.$transaction).toHaveBeenCalledWith(
         expect.any(Function),
         expect.objectContaining({ isolationLevel: "RepeatableRead" })
      );
      expect(db.challenge.findMany.mock.calls[1][0]).toMatchObject({
         where: { id: { gt: "a" } },
         orderBy: { id: "asc" },
         take: 1,
         select: {
            tasks: { where: { taskType: "WEEKLY" } },
            participants: {
               where: {
                  OR: [
                     { enrolledAt: { lt: new Date(CUTOFF_EXCLUSIVE) } },
                     {
                        dailyStudyLogs: {
                           some: {
                              logDate: {
                                 gte: new Date("2026-01-01"),
                                 lt: new Date(CUTOFF_EXCLUSIVE),
                              },
                              createdAt: { lt: new Date(CUTOFF_EXCLUSIVE) },
                           },
                        },
                     },
                  ],
               },
               select: {
                  dailyStudyLogs: {
                     where: {
                        logDate: {
                           gte: new Date("2026-01-01"),
                           lt: new Date("2026-12-12"),
                        },
                        createdAt: { lt: new Date("2026-12-12") },
                     },
                  },
               },
            },
         },
      });
      expect(db.$disconnect).toHaveBeenCalledOnce();
   });
   it("rejects re-enrollment retaining earlier logs instead of understating effort", async () => {
      const changed = row("ongoing");
      const enrolledAt = new Date(CUTOFF_EXCLUSIVE);
      db.challenge.findMany.mockResolvedValue([
         {
            ...changed,
            resultsLockedAt: null,
            participants: [
               {
                  ...changed.participants[0],
                  enrolledAt,
                  updatedAt: enrolledAt,
               },
            ],
         },
      ]);
      await expect(readAnnualSource(url, evidence)).rejects.toThrow(
         /post-cutoff/
      );
   });
   it.each([true, false])(
      "omits post-lock targets independently of roster and cap (%s)",
      async (cap) => {
         const changed = row("solo");
         changed.lockedCapChallengeHoursAtTarget = cap;
         changed.participants[0].updatedAt = new Date("2026-12-11T23:00:00Z");
         changed.participants[0].targetSeconds = 20;
         db.challenge.findMany.mockResolvedValue([changed]);
         const report = await readAnnualSource(url, evidence);
         expect(report.members.get("A")).toMatchObject({
            totalSeconds: 10,
            targetsMet: 0,
            verifiedTasksDone: 1,
            events: [{ result: "locked", targetMet: null, team: "none" }],
         });
      }
   );
   it("suppresses team claims for the entire roster after a post-lock reassignment", async () => {
      const original = row("a");
      const participant = original.participants[0];
      db.challenge.findMany.mockResolvedValue([
         {
            ...original,
            format: "DUOS",
            teams: [{ id: "red", isDeleted: false, deletionTime: null }],
            participants: [
               { ...participant, teamId: "red" },
               {
                  ...participant,
                  userId: "B",
                  teamId: "red",
                  updatedAt: new Date("2026-12-11T23:00:00Z"),
               },
            ],
         },
      ]);
      const result = await readAnnualSource(url, evidence);
      expect(result.members.get("A")).toMatchObject({
         totalSeconds: 10,
         partners: [],
         events: [{ team: null, targetMet: true }],
      });
      expect(result.members.get("B")?.events[0].targetMet).toBeNull();
   });
   it("rejects changed retained participants before scoring", async () => {
      const changed = row("b");
      changed.participants[0].updatedAt = new Date(CUTOFF_EXCLUSIVE);
      db.challenge.findMany.mockResolvedValue([changed]);
      await expect(readAnnualSource(url, evidence)).rejects.toThrow(
         /post-cutoff/
      );
   });
   it("omits unconfirmed history even when a task happens to be complete", async () => {
      db.challenge.findMany.mockResolvedValue([row("a")]);
      const result = await readAnnualSource(url, {
         ...evidence,
         weeklyTaskHistoryComplete: false,
      });
      expect(result.members.get("A")?.verifiedTasksDone).toBeNull();
   });
   it("rejects an absent URL, unmarked restore, writable source or missing configuration", async () => {
      await expect(readAnnualSource("", evidence)).rejects.toThrow(/cutoff/);
      await expect(
         readAnnualSource(url, {
            ...evidence,
            backupStartedAt: "2026-12-11T00:00:00Z",
         })
      ).rejects.toThrow(/cutoff/);
      await expect(
         readAnnualSource(url, { ...evidence, dailyCapSeconds: 0 })
      ).rejects.toThrow();
      db.$queryRaw
         .mockResolvedValueOnce([{ readOnly: true, sourceId: null }])
         .mockResolvedValueOnce([{ readOnly: false, sourceId: BACKUP_OBJECT }]);
      await expect(readAnnualSource(url, evidence)).rejects.toThrow(
         /read-only/
      );
      await expect(readAnnualSource(url, evidence)).rejects.toThrow(
         /read-only/
      );
      await expect(
         readAnnualSource(url, { ...evidence, dailyCapSeconds: 7200 })
      ).rejects.toThrow(/daily cap/);
      expect(db.challenge.findMany).not.toHaveBeenCalled();
   });
   it("rejects late changes instead of returning a partial report", async () => {
      const changed = row("b");
      changed.participants[0].dailyStudyLogs[0].updatedAt = new Date(
         CUTOFF_EXCLUSIVE
      );
      db.challenge.findMany
         .mockResolvedValueOnce([row("a")])
         .mockResolvedValueOnce([changed]);
      await expect(readAnnualSource(url, evidence, 1)).rejects.toThrow(
         /post-cutoff/
      );
      expect(db.$disconnect).toHaveBeenCalledOnce();
   });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/core/db";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import {
   applyAutoTeamPreset,
   getAutoTeamPlanContext,
} from "./auto-team.repository";
import type { AutoTeamPreset } from "@/features/challenges/domain/auto-team-creation";
import { getEffectiveYptSettings } from "@/features/ypt-settings/data/ypt-settings.repository";

const prismaMock = vi.hoisted(() => {
   const mock = {
      challenge: { findUnique: vi.fn() },
      team: { findMany: vi.fn(), findUnique: vi.fn() },
      challengeParticipant: {
         findMany: vi.fn(),
         findUnique: vi.fn(),
         update: vi.fn(),
         count: vi.fn(),
      },
      $queryRaw: vi.fn(),
      $transaction: vi.fn(),
   };

   mock.$transaction.mockImplementation(
      async (callback: (tx: typeof mock) => unknown) => callback(mock)
   );

   return mock;
});

vi.mock("@/core/db", () => ({
   prisma: prismaMock,
}));

vi.mock("@/features/audit/data/audit-log.repository", () => ({
   recordAuditEvent: vi.fn(),
}));

vi.mock("@/features/ypt-settings/data/ypt-settings.repository", () => ({
   getEffectiveYptSettings: vi.fn(),
}));

const DAY = 24 * 60 * 60 * 1000;

function challengeFixture(overrides: Record<string, unknown> = {}) {
   const now = Date.now();
   return {
      id: "chal-1",
      format: "TEAM_VS_TEAM",
      startAt: new Date(now - DAY),
      endAt: new Date(now + DAY),
      resultsLockedAt: null,
      isDeleted: false,
      ...overrides,
   };
}

function activeChallenge(overrides: Record<string, unknown> = {}) {
   return challengeFixture({
      startAt: new Date(Date.now() - DAY),
      endAt: new Date(Date.now() + DAY),
      ...overrides,
   });
}

describe("auto team repository", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(prisma.$queryRaw).mockResolvedValue([
         { id: "chal-1" },
      ] as never);
      vi.mocked(getEffectiveYptSettings).mockResolvedValue({
         maxCountedDailyStudySeconds: 1_800,
         capChallengeHoursAtTarget: false,
      } as never);
   });

   describe("getAutoTeamPlanContext", () => {
      it("loads teams and unassigned candidates", async () => {
         vi.mocked(prisma.challenge.findUnique).mockResolvedValue(
            activeChallenge() as never
         );
         vi.mocked(prisma.team.findMany).mockResolvedValue([
            {
               id: "team-1",
               name: "Team A",
               color: "#123456",
               maxMembers: null,
            },
            {
               id: "team-2",
               name: "Team B",
               color: "#abcdef",
               maxMembers: null,
            },
         ] as never);
         vi.mocked(prisma.challengeParticipant.findMany)
            .mockResolvedValueOnce([
               {
                  id: "p1",
                  userId: "user-1",
                  targetSeconds: 3600,
                  user: { displayName: "Alice", username: "alice" },
               },
            ] as never)
            .mockResolvedValueOnce([] as never);

         const context = await getAutoTeamPlanContext({
            challengeId: "chal-1",
         });

         expect(context.challengeId).toBe("chal-1");
         expect(context.format).toBe("TEAM_VS_TEAM");
         expect(context.status).toBe("ACTIVE");
         expect(context.resultsLockedAt).toBeNull();
         expect(context.teams).toHaveLength(2);
         expect(context.teamColors).toEqual([
            { teamId: "team-1", color: "#123456" },
            { teamId: "team-2", color: "#abcdef" },
         ]);
         expect(context.candidates).toEqual([
            {
               participantId: "p1",
               targetSeconds: 3600,
               name: "Alice",
               recentBattles: [],
               historicalDailyAverageSeconds: 514,
               caliberScoreSecondsPerDay: 514,
            },
         ]);
         expect(prisma.challengeParticipant.findMany).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({
               where: {
                  userId: { in: ["user-1"] },
                  challengeId: { not: "chal-1" },
                  isWithdrawn: false,
                  challenge: {
                     is: {
                        isDeleted: false,
                        resultsLockedAt: { not: null },
                     },
                  },
               },
            })
         );
         expect(getEffectiveYptSettings).toHaveBeenCalledOnce();
      });

      it("passes remaining active capacity to the planner", async () => {
         vi.mocked(prisma.challenge.findUnique).mockResolvedValue(
            activeChallenge() as never
         );
         vi.mocked(prisma.team.findMany).mockResolvedValue([
            {
               id: "team-1",
               name: "Team A",
               color: null,
               maxMembers: 4,
               _count: { participants: 3 },
            },
         ] as never);
         vi.mocked(prisma.challengeParticipant.findMany).mockResolvedValueOnce(
            [] as never
         );

         const context = await getAutoTeamPlanContext({
            challengeId: "chal-1",
         });

         expect(context.teams).toEqual([
            { teamId: "team-1", name: "Team A", maxMembers: 1 },
         ]);
         expect(prisma.team.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
               select: expect.objectContaining({
                  _count: {
                     select: {
                        participants: { where: { isWithdrawn: false } },
                     },
                  },
               }),
            })
         );
      });

      it("maps finalized histories in one batch and resolves legacy cap snapshots", async () => {
         vi.mocked(prisma.challenge.findUnique).mockResolvedValue(
            activeChallenge() as never
         );
         vi.mocked(prisma.team.findMany).mockResolvedValue([] as never);
         vi.mocked(prisma.challengeParticipant.findMany)
            .mockResolvedValueOnce([
               {
                  id: "p1",
                  userId: "user-1",
                  targetSeconds: 7_000,
                  user: { displayName: "Alice", username: "alice" },
               },
               {
                  id: "p2",
                  userId: "user-2",
                  targetSeconds: 14_000,
                  user: { displayName: "Bob", username: "bob" },
               },
            ] as never)
            .mockResolvedValueOnce([
               {
                  userId: "user-1",
                  targetSeconds: 7_200,
                  challenge: {
                     id: "history-locked",
                     title: "Locked battle",
                     startAt: new Date("2026-01-01T00:00:00.000Z"),
                     endAt: new Date("2026-01-03T00:00:00.000Z"),
                     resultsLockedAt: new Date("2026-01-04T00:00:00.000Z"),
                     lockedMaxCountedDailyStudySeconds: 3_600,
                     lockedCapChallengeHoursAtTarget: true,
                  },
                  dailyStudyLogs: [
                     {
                        logDate: new Date("2026-01-01T00:00:00.000Z"),
                        durationSeconds: 7_200,
                     },
                  ],
               },
               {
                  userId: "user-2",
                  targetSeconds: 50_000,
                  challenge: {
                     id: "history-legacy",
                     title: "Legacy battle",
                     startAt: new Date("2026-01-01T00:00:00.000Z"),
                     endAt: new Date("2026-01-03T00:00:00.000Z"),
                     resultsLockedAt: new Date("2026-01-05T00:00:00.000Z"),
                     lockedMaxCountedDailyStudySeconds: null,
                     lockedCapChallengeHoursAtTarget: null,
                  },
                  dailyStudyLogs: [
                     {
                        logDate: new Date("2026-01-01T00:00:00.000Z"),
                        durationSeconds: 3_600,
                     },
                     {
                        logDate: new Date("2026-01-02T00:00:00.000Z"),
                        durationSeconds: 3_600,
                     },
                  ],
               },
            ] as never);

         const context = await getAutoTeamPlanContext({
            challengeId: "chal-1",
         });

         expect(context.candidates).toEqual([
            expect.objectContaining({
               participantId: "p1",
               recentBattles: [
                  expect.objectContaining({
                     challengeId: "history-locked",
                     countedStudySeconds: 3_600,
                     averageDailyStudySeconds: 1_800,
                  }),
               ],
            }),
            expect.objectContaining({
               participantId: "p2",
               recentBattles: [
                  expect.objectContaining({
                     challengeId: "history-legacy",
                     countedStudySeconds: 3_600,
                     averageDailyStudySeconds: 1_800,
                  }),
               ],
            }),
         ]);
         expect(prisma.challengeParticipant.findMany).toHaveBeenCalledTimes(2);
         expect(getEffectiveYptSettings).toHaveBeenCalledOnce();
         expect(context.candidates[0]).not.toHaveProperty("userId");
         expect(context.candidates[1]).not.toHaveProperty("userId");
      });

      it("throws when the challenge does not exist", async () => {
         vi.mocked(prisma.challenge.findUnique).mockResolvedValue(
            null as never
         );

         await expect(
            getAutoTeamPlanContext({ challengeId: "missing" })
         ).rejects.toThrow("Challenge not found.");
      });
   });

   describe("applyAutoTeamPreset", () => {
      const preset: AutoTeamPreset = {
         id: "auto-1",
         assignments: [
            {
               kind: "team",
               teamId: "team-1",
               teamName: "Team A",
               participantIds: ["p1"],
            },
         ],
      };

      it("assigns preset participants and audits each assignment", async () => {
         vi.mocked(prisma.challenge.findUnique).mockResolvedValue(
            activeChallenge() as never
         );
         vi.mocked(prisma.challengeParticipant.findUnique).mockResolvedValue({
            id: "p1",
            challengeId: "chal-1",
            teamId: null,
            isWithdrawn: false,
         } as never);
         vi.mocked(prisma.team.findUnique).mockResolvedValue({
            id: "team-1",
            challengeId: "chal-1",
            isDeleted: false,
            maxMembers: null,
         } as never);
         vi.mocked(prisma.challengeParticipant.count).mockResolvedValue(
            0 as never
         );
         vi.mocked(prisma.challengeParticipant.update).mockResolvedValue({
            id: "p1",
            user: { id: "user-1", displayName: "Alice", username: "alice" },
         } as never);
         vi.mocked(prisma.challengeParticipant.findMany).mockResolvedValue([
            { teamId: "team-1" },
         ] as never);

         const result = await applyAutoTeamPreset({
            challengeId: "chal-1",
            preset,
            admin: { id: "admin-1", username: "admin" },
         });

         expect(result).toEqual({
            assigned: [{ participantId: "p1", userId: "user-1" }],
            teamFormationDone: true,
         });
         expect(prisma.challengeParticipant.findMany).toHaveBeenCalledWith({
            where: { challengeId: "chal-1", isWithdrawn: false },
            select: { teamId: true },
         });
         expect(
            vi.mocked(prisma.$queryRaw).mock.invocationCallOrder[0]
         ).toBeLessThan(
            vi.mocked(prisma.challengeParticipant.count).mock
               .invocationCallOrder[0]
         );
         expect(prisma.challengeParticipant.count).toHaveBeenCalledWith({
            where: { teamId: "team-1", isWithdrawn: false },
         });
         expect(
            vi.mocked(prisma.$queryRaw).mock.invocationCallOrder[0]
         ).toBeLessThan(
            vi.mocked(prisma.challengeParticipant.update).mock
               .invocationCallOrder[0]
         );
         expect(prisma.challengeParticipant.update).toHaveBeenCalledWith({
            where: { id: "p1" },
            data: { teamId: "team-1" },
            select: {
               id: true,
               user: {
                  select: { id: true, displayName: true, username: true },
               },
            },
         });
         expect(recordAuditEvent).toHaveBeenCalledWith(
            expect.objectContaining({
               actorId: "admin-1",
               actionType: "ROSTER_AUTO_ASSIGNED",
               targetEntityId: "p1",
               targetEntityType: "PARTICIPANT",
               challengeId: "chal-1",
               previousValue: { teamId: null },
               newValue: { teamId: "team-1" },
            }),
            { transactionClient: expect.anything() }
         );
      });

      it("reports false when another active participant remains unassigned", async () => {
         vi.mocked(prisma.challenge.findUnique).mockResolvedValue(
            activeChallenge() as never
         );
         vi.mocked(prisma.challengeParticipant.findUnique).mockResolvedValue({
            id: "p1",
            challengeId: "chal-1",
            teamId: null,
            isWithdrawn: false,
         } as never);
         vi.mocked(prisma.team.findUnique).mockResolvedValue({
            id: "team-1",
            challengeId: "chal-1",
            isDeleted: false,
            maxMembers: null,
         } as never);
         vi.mocked(prisma.challengeParticipant.count).mockResolvedValue(
            0 as never
         );
         vi.mocked(prisma.challengeParticipant.update).mockResolvedValue({
            id: "p1",
            user: { id: "user-1", displayName: "Alice", username: "alice" },
         } as never);
         vi.mocked(prisma.challengeParticipant.findMany).mockResolvedValue([
            { teamId: "team-1" },
            { teamId: null },
         ] as never);

         const result = await applyAutoTeamPreset({
            challengeId: "chal-1",
            preset,
            admin: { id: "admin-1", username: "admin" },
         });

         expect(result.teamFormationDone).toBe(false);
      });

      it("throws when the participant is no longer unassigned (stale plan)", async () => {
         vi.mocked(prisma.challenge.findUnique).mockResolvedValue(
            activeChallenge() as never
         );
         vi.mocked(prisma.challengeParticipant.findUnique).mockResolvedValue({
            id: "p1",
            challengeId: "chal-1",
            teamId: "team-1",
            isWithdrawn: false,
         } as never);

         await expect(
            applyAutoTeamPreset({
               challengeId: "chal-1",
               preset,
               admin: { id: "admin-1", username: "admin" },
            })
         ).rejects.toThrow("Roster changed while applying the preset.");
      });
   });
});

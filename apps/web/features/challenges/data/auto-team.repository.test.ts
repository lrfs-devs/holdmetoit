import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/core/db";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import {
   applyAutoTeamPreset,
   getAutoTeamPlanContext,
} from "./auto-team.repository";
import type { AutoTeamPreset } from "@/features/challenges/domain/auto-team-creation";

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
   });

   describe("getAutoTeamPlanContext", () => {
      it("loads teams and unassigned candidates", async () => {
         vi.mocked(prisma.challenge.findUnique).mockResolvedValue(
            activeChallenge() as never
         );
         vi.mocked(prisma.team.findMany).mockResolvedValue([
            { id: "team-1", name: "Team A", maxMembers: null },
            { id: "team-2", name: "Team B", maxMembers: null },
         ] as never);
         vi.mocked(prisma.challengeParticipant.findMany).mockResolvedValue([
            {
               id: "p1",
               targetSeconds: 3600,
               user: { displayName: "Alice", username: "alice" },
            },
         ] as never);

         const context = await getAutoTeamPlanContext({
            challengeId: "chal-1",
         });

         expect(context.challengeId).toBe("chal-1");
         expect(context.format).toBe("TEAM_VS_TEAM");
         expect(context.status).toBe("ACTIVE");
         expect(context.resultsLockedAt).toBeNull();
         expect(context.teams).toHaveLength(2);
         expect(context.candidates).toEqual([
            { participantId: "p1", targetSeconds: 3600, name: "Alice" },
         ]);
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

         const result = await applyAutoTeamPreset({
            challengeId: "chal-1",
            preset,
            admin: { id: "admin-1", username: "admin" },
         });

         expect(result).toEqual([{ participantId: "p1", userId: "user-1" }]);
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

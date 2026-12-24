import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/core/db";
import { lockChallengeResults } from "@/features/challenges/data/challenge-admin.repository";
import { runDuelMaintenance } from "./duel-maintenance";

vi.mock("@/core/db", () => ({ prisma: { duel: { findMany: vi.fn() } } }));
vi.mock("@/features/challenges/data/challenge-admin.repository", () => ({
   lockChallengeResults: vi.fn(),
}));
vi.mock("./duel.repository", () => ({
   expireStaleDuelInvites: vi.fn(async () => 0),
}));

describe("runDuelMaintenance", () => {
   it("skips reopened duels and locks with scheduler authority", async () => {
      vi.mocked(prisma.duel.findMany).mockResolvedValue([
         { challengeId: "c_1" },
      ] as never);

      await runDuelMaintenance();

      expect(prisma.duel.findMany).toHaveBeenCalledWith(
         expect.objectContaining({
            where: expect.objectContaining({
               challenge: expect.objectContaining({
                  auditLogs: { none: { actionType: "CHALLENGE_UNLOCKED" } },
               }),
            }),
         })
      );
      expect(lockChallengeResults).toHaveBeenCalledWith(
         "c_1",
         { id: null, username: "system" },
         expect.objectContaining({ scheduled: true })
      );
   });
});

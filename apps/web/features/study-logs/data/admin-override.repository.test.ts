import { beforeEach, describe, expect, it, vi } from "vitest";
import { executeAdminHoursOverride } from "./admin-override.repository";

const { findUnique, tx } = vi.hoisted(() => ({
   findUnique: vi.fn(),
   tx: {
      $queryRaw: vi.fn(),
      challenge: { findUnique: vi.fn() },
      dailyStudyLog: { update: vi.fn() },
   },
}));

vi.mock("@/core/db", () => ({
   prisma: {
      dailyStudyLog: { findUnique },
      $transaction: (run: (client: typeof tx) => unknown) => run(tx),
   },
}));
vi.mock("@/features/audit/data/audit-log.repository", () => ({
   recordAuditEvent: vi.fn(),
}));

const override = () =>
   executeAdminHoursOverride({
      participantId: "p_1",
      logDate: "2026-01-02",
      durationSeconds: 14_400,
      reason: "Fixing a sync error",
      admin: { id: "a_1", username: "admin" },
   });

describe("executeAdminHoursOverride on duels", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      const log = {
         id: "log_1",
         durationSeconds: 7200,
         isOverride: false,
         participant: { challengeId: "c_1", user: null },
      };
      findUnique.mockResolvedValue(log);
      tx.dailyStudyLog.update.mockResolvedValue(log);
   });

   it("refuses to change hours of a locked duel", async () => {
      tx.challenge.findUnique.mockResolvedValue({
         resultsLockedAt: new Date(),
         duel: { id: "d_1" },
      });

      await expect(override()).rejects.toThrow("Unlock this duel's results");
      expect(tx.dailyStudyLog.update).not.toHaveBeenCalled();
   });

   it("still corrects a locked ordinary challenge", async () => {
      tx.challenge.findUnique.mockResolvedValue({
         resultsLockedAt: new Date(),
         duel: null,
      });

      await override();

      expect(tx.dailyStudyLog.update).toHaveBeenCalledOnce();
   });
});

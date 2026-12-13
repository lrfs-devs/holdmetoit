import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

vi.mock("@/core/db", () => ({
   prisma: {
      yptCronSettings: {
         findUnique: vi.fn(),
         upsert: vi.fn(),
      },
      $transaction: vi.fn(),
   },
}));

vi.mock("@/features/audit/data/audit-log.repository", () => ({
   recordAuditEvent: vi.fn(),
}));

import { prisma } from "@/core/db";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import {
   getEffectiveYptSettings,
   getYptSettingsViewModel,
   resetYptSettingsCache,
   updateYptCronSettings,
} from "./ypt-settings.repository";

const ACTOR = { id: "dev_1", username: "dev", displayName: "Dev" };

function settingsRow(overrides: Record<string, unknown> = {}) {
   return {
      id: "default",
      updatedAt: new Date("2026-12-04T00:00:00.000Z"),
      updatedBy: null,
      ...overrides,
   };
}

let mockTx: {
   yptCronSettings: {
      findUnique: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
   };
};

beforeEach(() => {
   vi.clearAllMocks();
   resetYptSettingsCache();

   mockTx = {
      yptCronSettings: {
         findUnique: vi.fn().mockResolvedValue(null),
         upsert: vi.fn().mockResolvedValue(settingsRow()),
      },
   };

   vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) =>
      cb(mockTx)
   );
   vi.mocked(prisma.yptCronSettings.findUnique).mockResolvedValue(
      settingsRow() as never
   );
   vi.mocked(recordAuditEvent).mockResolvedValue({ id: "audit_1" } as never);
});

afterEach(() => {
   vi.unstubAllEnvs();
});

describe("ypt-settings repository", () => {
   it("persists exact weekly-target bounds without widening to a whole hour", async () => {
      await updateYptCronSettings(
         { minWeeklyTargetSeconds: 5_400, maxWeeklyTargetSeconds: 6_300 },
         ACTOR
      );

      expect(mockTx.yptCronSettings.upsert).toHaveBeenCalledWith(
         expect.objectContaining({
            create: expect.objectContaining({
               minWeeklyTargetSeconds: 5_400,
               maxWeeklyTargetSeconds: 6_300,
            }),
            update: expect.objectContaining({
               minWeeklyTargetSeconds: 5_400,
               maxWeeklyTargetSeconds: 6_300,
            }),
         })
      );
   });

   it("does not let a stale in-flight load overwrite a newer cache entry", async () => {
      // The in-process cache is bypassed under NODE_ENV=test.
      vi.stubEnv("NODE_ENV", "production");

      const oldRow = settingsRow({
         maxCountedDailyStudySeconds: 10_800,
         maxDailyStudySeconds: 72_000,
      });
      const newRow = settingsRow({
         maxCountedDailyStudySeconds: 43_200,
         maxDailyStudySeconds: 72_000,
      });

      let resolveOld: (value: unknown) => void = () => {};
      const oldLoad = new Promise((resolve) => {
         resolveOld = resolve;
      });

      const findUnique = vi.mocked(prisma.yptCronSettings.findUnique);
      findUnique.mockImplementationOnce(() => oldLoad as never);
      findUnique.mockResolvedValueOnce(newRow as never);

      const staleLoad = getEffectiveYptSettings();
      resetYptSettingsCache();
      await getYptSettingsViewModel();
      resolveOld(oldRow);
      await staleLoad;

      const effective = await getEffectiveYptSettings();

      expect(effective.maxCountedDailyStudySeconds).toBe(43_200);
      expect(findUnique).toHaveBeenCalledTimes(2);
   });

   it("retries a serialization conflict and uses Serializable isolation", async () => {
      vi.mocked(prisma.yptCronSettings.findUnique).mockResolvedValue(
         settingsRow({
            maxCountedDailyStudySeconds: 43_200,
            maxDailyStudySeconds: 72_000,
         }) as never
      );

      const conflict = new Prisma.PrismaClientKnownRequestError(
         "serialization conflict",
         { code: "P2034", clientVersion: "test" }
      );
      const transactionMock = vi.mocked(prisma.$transaction as any);
      transactionMock
         .mockRejectedValueOnce(conflict)
         .mockImplementationOnce(async (cb: any) => cb(mockTx));

      const result = await updateYptCronSettings(
         { maxDailyStudySeconds: 72_000 },
         ACTOR
      );

      expect(transactionMock).toHaveBeenCalledTimes(2);
      expect(transactionMock).toHaveBeenLastCalledWith(expect.any(Function), {
         isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
      expect(result.effective.maxDailyStudySeconds).toBe(72_000);
      expect(recordAuditEvent).toHaveBeenCalledTimes(1);
   });

   it("rejects a counted/daily combination that exceeds the new daily cap", async () => {
      mockTx.yptCronSettings.findUnique.mockResolvedValue({
         id: "default",
         maxCountedDailyStudySeconds: 43_200,
         maxDailyStudySeconds: 72_000,
      });

      await expect(
         updateYptCronSettings({ maxDailyStudySeconds: 36_000 }, ACTOR)
      ).rejects.toThrow(
         "Daily leaderboard limit cannot exceed the full daily max log limit."
      );
   });
});

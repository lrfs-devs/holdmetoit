import { describe, expect, it } from "vitest";
import {
   buildDirtyYptSettingsPatch,
   parseYptGroupIdsList,
   resolveYptSettings,
} from "./ypt-settings.domain";
import {
   joinYptGroupSchema,
   updateYptSettingsSchema,
} from "./ypt-settings.schema";

describe("ypt-settings domain", () => {
   it("falls back to env YPT_GROUP_IDS and code defaults when DB row is null", () => {
      const result = resolveYptSettings(null, { YPT_GROUP_IDS: "111, 222" });

      expect(result.effective.yptGroupIds).toEqual(["111", "222"]);
      expect(result.sources.yptGroupIds).toBe("ENV");
      expect(result.effective.maxCountedDailyStudySeconds).toBe(50_400);
      expect(result.effective.maxDailyStudySeconds).toBe(72_000);
      expect(result.effective.maxContinuousSessionSeconds).toBe(14_400);
      expect(result.effective.coinSecondsPerCoin).toBe(36);
      expect(result.effective.minWeeklyTargetSeconds).toBe(3_600);
      expect(result.effective.maxWeeklyTargetSeconds).toBe(378_000);
      expect(result.effective.capChallengeHoursAtTarget).toBe(true);
      expect(result.sources.maxCountedDailyStudySeconds).toBe("DEFAULT");
      expect(result.sources.maxDailyStudySeconds).toBe("DEFAULT");
      expect(result.sources.capChallengeHoursAtTarget).toBe("DEFAULT");
      expect(result.effective.wrappedDisclosureAt).toBeNull();
      expect(result.overrides.wrappedDisclosureAt).toBeNull();
      expect(result.sources.wrappedDisclosureAt).toBe("DEFAULT");
   });

   it("applies DB overrides with provenance DB_OVERRIDE", () => {
      const result = resolveYptSettings(
         {
            ingestEnabled: false,
            yptGroupIds: ["333", "444"],
            pollIntervalSeconds: 60,
            maxCountedDailyStudySeconds: 43_200,
            maxDailyStudySeconds: 64_800,
            maxContinuousSessionSeconds: 7_200,
            cronLogRetentionDays: 14,
            backupEnabled: true,
            backupCatchUpEnabled: false,
            backupCatchUpDelaySeconds: 90,
            backupRetentionDays: 45,
            backupPrefix: "nightly",
            capChallengeHoursAtTarget: false,
            wrappedDisclosureAt: new Date("2026-12-24T00:00:00.000Z"),
         },
         { YPT_GROUP_IDS: "111,222" }
      );

      expect(result.effective.ingestEnabled).toBe(false);
      expect(result.effective.yptGroupIds).toEqual(["333", "444"]);
      expect(result.effective.pollIntervalSeconds).toBe(60);
      expect(result.effective.maxCountedDailyStudySeconds).toBe(43_200);
      expect(result.effective.maxDailyStudySeconds).toBe(64_800);
      expect(result.effective.maxContinuousSessionSeconds).toBe(7_200);
      expect(result.effective.capChallengeHoursAtTarget).toBe(false);
      expect(result.sources.yptGroupIds).toBe("DB_OVERRIDE");
      expect(result.sources.backupPrefix).toBe("DB_OVERRIDE");
      expect(result.sources.capChallengeHoursAtTarget).toBe("DB_OVERRIDE");
      expect(result.effective.wrappedDisclosureAt).toBe(
         "2026-12-24T00:00:00.000Z"
      );
      expect(result.overrides.wrappedDisclosureAt).toBe(
         "2026-12-24T00:00:00.000Z"
      );
      expect(result.sources.wrappedDisclosureAt).toBe("DB_OVERRIDE");
   });

   it("clamps maxCountedDailyStudySeconds to maxDailyStudySeconds", () => {
      const result = resolveYptSettings({
         maxCountedDailyStudySeconds: 70_000,
         maxDailyStudySeconds: 60_000,
      });

      expect(result.effective.maxDailyStudySeconds).toBe(60_000);
      expect(result.effective.maxCountedDailyStudySeconds).toBe(60_000);
   });

   it("preserves configured weekly-target bounds even when they exclude whole hours", () => {
      const result = resolveYptSettings({
         minWeeklyTargetSeconds: 5_400,
         maxWeeklyTargetSeconds: 6_300,
      });

      expect(result.effective.minWeeklyTargetSeconds).toBe(5_400);
      expect(result.effective.maxWeeklyTargetSeconds).toBe(6_300);
   });

   it("deduplicates and trims parsed group IDs", () => {
      expect(parseYptGroupIdsList([" 100 ", "200", "100", ""])).toEqual([
         "100",
         "200",
      ]);
      expect(parseYptGroupIdsList([])).toEqual([]);
      expect(parseYptGroupIdsList(null)).toBeNull();
   });
});

describe("ypt-settings zod schemas", () => {
   it("rejects maxCountedDailyStudySeconds greater than maxDailyStudySeconds", () => {
      const parsed = updateYptSettingsSchema.safeParse({
         maxCountedDailyStudySeconds: 60_000,
         maxDailyStudySeconds: 50_400,
      });
      expect(parsed.success).toBe(false);
   });

   it("rejects non-numeric group IDs", () => {
      const parsed = joinYptGroupSchema.safeParse({
         groupId: "abc",
      });
      expect(parsed.success).toBe(false);
   });

   it("rejects minWeeklyTargetSeconds greater than maxWeeklyTargetSeconds", () => {
      const parsed = updateYptSettingsSchema.safeParse({
         minWeeklyTargetSeconds: 200_000,
         maxWeeklyTargetSeconds: 100_000,
      });
      expect(parsed.success).toBe(false);
   });

   it("allows partial updates when only one paired field is sent", () => {
      const parsed = updateYptSettingsSchema.safeParse({
         coinSecondsPerCoin: 20,
      });
      expect(parsed.success).toBe(true);
   });

   it("computes dirty-only patch comparing draft against effective baseline", () => {
      const baseline = resolveYptSettings(null).effective;
      const patch = buildDirtyYptSettingsPatch(baseline, {
         ...baseline,
         pollIntervalSeconds: 45,
         coinSecondsPerCoin: 20,
      });

      expect(patch).toEqual({
         pollIntervalSeconds: 45,
         coinSecondsPerCoin: 20,
      });
   });
});

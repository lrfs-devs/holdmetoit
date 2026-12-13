import { describe, expect, it } from "vitest";
import { computeChallengeLockV2FlushPayload } from "./v2-lock-flush";

describe("computeChallengeLockV2FlushPayload (zero-grace cutoff math)", () => {
   const challengeStartAt = new Date("2026-10-05T00:00:00.000Z");

   it("closes active session strictly at challenge.endAt with zero grace", () => {
      const challengeEndAt = new Date("2026-10-12T00:00:00.000Z");
      const plan = computeChallengeLockV2FlushPayload({
         openLog: {
            id: "v2_1",
            participantId: "p_1",
            logDate: new Date("2026-10-11T00:00:00.000Z"),
            dayNumber: 7,
            durationSeconds: 3600,
            activeSessionStartedAt: new Date("2026-10-11T23:30:00.000Z"),
            lastSessionStartAt: new Date("2026-10-11T23:30:00.000Z"),
            lastCapStoppedAt: null,
         },
         challengeStartAt,
         challengeEndAt,
      });

      expect(plan.durationSeconds).toBe(3600 + 1800);
      expect(plan.status).toBe("OFFLINE");
      expect(plan.activeSessionStartedAt).toBeNull();
      expect(plan.capStoppedSessionStartAt).toBeNull();
      expect(plan.overflowWrites).toEqual([]);
   });

   it("splits open session across challenge day boundaries and preserves capStoppedSessionStartAt", () => {
      const challengeEndAt = new Date("2026-10-12T00:00:00.000Z");
      const anchor = new Date("2026-10-10T22:00:00.000Z");
      const plan = computeChallengeLockV2FlushPayload({
         openLog: {
            id: "v2_day6",
            participantId: "p_1",
            logDate: new Date("2026-10-10T00:00:00.000Z"),
            dayNumber: 6,
            durationSeconds: 1000,
            activeSessionStartedAt: anchor,
            lastSessionStartAt: anchor,
            lastCapStoppedAt: null,
         },
         challengeStartAt,
         challengeEndAt,
         maxContinuousSessionSeconds: 14_400,
      });

      expect(plan.dayNumber).toBe(6);
      expect(plan.durationSeconds).toBe(1000 + 7200);
      expect(plan.status).toBe("OFFLINE");
      expect(plan.capStoppedSessionStartAt).toBeNull();
      expect(plan.overflowWrites).toHaveLength(1);
      expect(plan.overflowWrites[0]?.dayNumber).toBe(7);
      expect(plan.overflowWrites[0]?.addedSeconds).toBe(7200);
      expect(plan.overflowWrites[0]?.status).toBe("CAP_STOPPED");
      expect(
         plan.overflowWrites[0]?.capStoppedSessionStartAt?.toISOString()
      ).toBe(anchor.toISOString());
   });
});

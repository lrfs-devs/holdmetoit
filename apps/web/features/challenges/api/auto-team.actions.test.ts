import { beforeEach, describe, expect, it, vi } from "vitest";

import {
   applyAutoTeamPresetAction,
   getAutoTeamPresetsAction,
} from "@/features/challenges/api/auto-team.actions";
import * as requireAdminModule from "@/features/auth/api/require-admin";
import * as autoTeamRepo from "@/features/challenges/data/auto-team.repository";
import { invalidateTags } from "@/core/cache";
import {
   buildAutoTeamPlan,
   getAutoTeamPresetFingerprint,
} from "@/features/challenges/domain/auto-team-creation";

const ADMIN = { id: "admin_1", username: "HostAdmin" };

vi.mock("@/core/cache", () => ({
   cacheTags: {
      challengeScoreboard: (challengeId: string) =>
         `challengeScoreboard:${challengeId}`,
      participantCockpit: (userId: string, challengeId: string) =>
         `participantCockpit:${userId}:${challengeId}`,
   },
   invalidateTags: vi.fn(),
}));

vi.mock("next/cache", () => ({
   revalidatePath: vi.fn(),
}));

vi.mock("@/features/auth/api/require-admin", () => ({
   AdminAccessError: class AdminAccessError extends Error {
      readonly code = "FORBIDDEN_NOT_ADMIN";
   },
   requireAdminUser: vi.fn(),
}));

vi.mock("@/features/challenges/data/auto-team.repository", () => ({
   getAutoTeamPlanContext: vi.fn(),
   applyAutoTeamPreset: vi.fn(),
}));

const CONTEXT = {
   challengeId: "chal-1",
   format: "TEAM_VS_TEAM",
   status: "ACTIVE",
   resultsLockedAt: null,
   teams: [
      { teamId: "team-1", name: "Team A", maxMembers: null },
      { teamId: "team-2", name: "Team B", maxMembers: null },
   ],
   teamColors: [
      { teamId: "team-1", color: "#123456" },
      { teamId: "team-2", color: "#abcdef" },
   ],
   candidates: [
      { participantId: "p1", targetSeconds: 3600, name: "Alice" },
      { participantId: "p2", targetSeconds: 1800, name: "Bob" },
   ],
};

const PRESET_FINGERPRINT = getAutoTeamPresetFingerprint(
   buildAutoTeamPlan({
      format: "TEAM_VS_TEAM",
      candidates: CONTEXT.candidates,
      teams: CONTEXT.teams,
   })[0]!
);

describe("auto team actions", () => {
   beforeEach(() => {
      vi.resetAllMocks();
      vi.mocked(requireAdminModule.requireAdminUser).mockResolvedValue(
         ADMIN as never
      );
      vi.mocked(autoTeamRepo.getAutoTeamPlanContext).mockResolvedValue(
         CONTEXT as never
      );
      vi.mocked(autoTeamRepo.applyAutoTeamPreset).mockResolvedValue([
         { participantId: "p1", userId: "user-1" },
      ] as never);
   });

   describe("getAutoTeamPresetsAction", () => {
      it("returns presets and candidates for an eligible challenge", async () => {
         const result = await getAutoTeamPresetsAction({
            challengeId: "chal-1",
         });

         expect(result.ok).toBe(true);
         if (!result.ok || !result.data) {
            throw new Error("expected ok result");
         }
         expect(result.data.challengeId).toBe("chal-1");
         expect(result.data.format).toBe("TEAM_VS_TEAM");
         expect(result.data.presets.length).toBeGreaterThan(0);
         expect(result.data.candidates).toHaveLength(2);
         expect(result.data.teamColors).toEqual(CONTEXT.teamColors);
      });

      it("rejects SOLOS challenges", async () => {
         vi.mocked(autoTeamRepo.getAutoTeamPlanContext).mockResolvedValue({
            ...CONTEXT,
            format: "SOLOS",
         } as never);

         const result = await getAutoTeamPresetsAction({
            challengeId: "chal-1",
         });

         expect(result).toMatchObject({
            ok: false,
            code: "UNSUPPORTED_FORMAT",
         });
      });

      it("rejects completed challenges", async () => {
         vi.mocked(autoTeamRepo.getAutoTeamPlanContext).mockResolvedValue({
            ...CONTEXT,
            status: "COMPLETED",
         } as never);

         const result = await getAutoTeamPresetsAction({
            challengeId: "chal-1",
         });

         expect(result).toMatchObject({
            ok: false,
            code: "NOT_ALLOWED",
         });
      });

      it("rejects invalid input", async () => {
         const result = await getAutoTeamPresetsAction({
            challengeId: "",
         } as never);

         expect(result).toMatchObject({
            ok: false,
            code: "INVALID_INPUT",
         });
      });
   });

   describe("applyAutoTeamPresetAction", () => {
      it("rejects an out-of-range preset index", async () => {
         const result = await applyAutoTeamPresetAction({
            challengeId: "chal-1",
            presetIndex: 99,
            format: "TEAM_VS_TEAM",
            presetFingerprint: PRESET_FINGERPRINT,
         });

         expect(result).toMatchObject({
            ok: false,
            code: "INVALID_PRESET",
         });
      });

      it("applies the selected preset and invalidates caches", async () => {
         const result = await applyAutoTeamPresetAction({
            challengeId: "chal-1",
            presetIndex: 0,
            format: "TEAM_VS_TEAM",
            presetFingerprint: PRESET_FINGERPRINT,
         });

         expect(result.ok).toBe(true);
         expect(autoTeamRepo.applyAutoTeamPreset).toHaveBeenCalledTimes(1);
         expect(invalidateTags).toHaveBeenCalled();
      });

      it("rejects a stale preset fingerprint without applying assignments", async () => {
         const result = await applyAutoTeamPresetAction({
            challengeId: "chal-1",
            presetIndex: 0,
            format: "TEAM_VS_TEAM",
            presetFingerprint: "stale-fingerprint",
         });

         expect(result).toMatchObject({ ok: false, code: "STALE_PRESET" });
         expect(autoTeamRepo.applyAutoTeamPreset).not.toHaveBeenCalled();
      });

      it("rejects a preset created for a different challenge format", async () => {
         const result = await applyAutoTeamPresetAction({
            challengeId: "chal-1",
            presetIndex: 0,
            format: "DUOS",
            presetFingerprint: PRESET_FINGERPRINT,
         });

         expect(result).toMatchObject({ ok: false, code: "STALE_PRESET" });
         expect(autoTeamRepo.applyAutoTeamPreset).not.toHaveBeenCalled();
      });
   });
});

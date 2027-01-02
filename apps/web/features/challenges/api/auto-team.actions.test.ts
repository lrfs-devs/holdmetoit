import { beforeEach, describe, expect, it, vi } from "vitest";

import {
   acceptTeamFormationAnnouncementAction,
   applyAutoTeamPresetAction,
   declineTeamFormationAnnouncementAction,
   getAutoTeamPresetsAction,
} from "@/features/challenges/api/auto-team.actions";
import * as requireAdminModule from "@/features/auth/api/require-admin";
import * as autoTeamRepo from "@/features/challenges/data/auto-team.repository";
import * as announcementRepo from "@/features/announcements/data/announcement.repository";
import * as announcementVars from "@/features/announcements/data/announcement-vars";
import { invalidateTags } from "@/core/cache";
import { revalidatePath } from "next/cache";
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

vi.mock("@/features/announcements/data/announcement.repository", () => ({
   acceptPendingTeamFormationAnnouncement: vi.fn(),
   createPendingTeamFormationAnnouncement: vi.fn(),
   declinePendingTeamFormationAnnouncement: vi.fn(),
   getPendingTeamFormationAnnouncement: vi.fn(),
}));

vi.mock("@/features/announcements/data/announcement-vars", () => ({
   buildChallengeAnnouncementVars: vi.fn(),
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

const PENDING_ANNOUNCEMENT = {
   id: "out-1",
   acceptReadyAt: "2027-01-01T00:01:00.000Z",
   remainingMs: 60_000,
};

describe("auto team actions", () => {
   beforeEach(() => {
      vi.resetAllMocks();
      vi.mocked(requireAdminModule.requireAdminUser).mockResolvedValue(
         ADMIN as never
      );
      vi.mocked(autoTeamRepo.getAutoTeamPlanContext).mockResolvedValue(
         CONTEXT as never
      );
      vi.mocked(autoTeamRepo.applyAutoTeamPreset).mockResolvedValue({
         assigned: [{ participantId: "p1", userId: "user-1" }],
         teamFormationDone: true,
      } as never);
      vi.mocked(
         announcementRepo.getPendingTeamFormationAnnouncement
      ).mockResolvedValue(null);
      vi.mocked(
         announcementVars.buildChallengeAnnouncementVars
      ).mockResolvedValue({ CHALLENGE_NAME: "Test" } as never);
      vi.mocked(
         announcementRepo.createPendingTeamFormationAnnouncement
      ).mockResolvedValue(PENDING_ANNOUNCEMENT);
      vi.mocked(
         announcementRepo.acceptPendingTeamFormationAnnouncement
      ).mockResolvedValue({ ok: true });
      vi.mocked(
         announcementRepo.declinePendingTeamFormationAnnouncement
      ).mockResolvedValue({ declined: true });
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
         expect(result.data.pendingTeamFormationAnnouncement).toBeNull();
      });

      it("returns a pending team formation announcement to resume cooldown", async () => {
         vi.mocked(
            announcementRepo.getPendingTeamFormationAnnouncement
         ).mockResolvedValue(PENDING_ANNOUNCEMENT);

         const result = await getAutoTeamPresetsAction({
            challengeId: "chal-1",
         });

         expect(result.ok).toBe(true);
         if (!result.ok || !result.data) {
            throw new Error("expected ok result");
         }
         expect(result.data.pendingTeamFormationAnnouncement).toEqual(
            PENDING_ANNOUNCEMENT
         );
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
         expect(
            announcementVars.buildChallengeAnnouncementVars
         ).toHaveBeenCalledWith("chal-1", "TEAM_FORMATION_DONE");
         expect(
            announcementRepo.createPendingTeamFormationAnnouncement
         ).toHaveBeenCalledWith({
            challengeId: "chal-1",
            vars: { CHALLENGE_NAME: "Test" },
            format: "TEAM_VS_TEAM",
         });
         if (!result.ok) throw new Error("expected ok result");
         expect(result.data?.teamFormationAnnouncement).toEqual(
            PENDING_ANNOUNCEMENT
         );
      });

      it("returns no pending announcement when team formation is incomplete", async () => {
         vi.mocked(autoTeamRepo.applyAutoTeamPreset).mockResolvedValue({
            assigned: [{ participantId: "p1", userId: "user-1" }],
            teamFormationDone: false,
         } as never);

         const result = await applyAutoTeamPresetAction({
            challengeId: "chal-1",
            presetIndex: 0,
            format: "TEAM_VS_TEAM",
            presetFingerprint: PRESET_FINGERPRINT,
         });

         expect(result.ok).toBe(true);
         if (!result.ok) throw new Error("expected ok result");
         expect(result.data?.teamFormationAnnouncement).toBeNull();
         expect(
            announcementRepo.createPendingTeamFormationAnnouncement
         ).not.toHaveBeenCalled();
      });

      it("keeps the roster apply successful when announcement creation fails", async () => {
         vi.mocked(
            announcementRepo.createPendingTeamFormationAnnouncement
         ).mockRejectedValue(new Error("db unavailable"));

         const result = await applyAutoTeamPresetAction({
            challengeId: "chal-1",
            presetIndex: 0,
            format: "TEAM_VS_TEAM",
            presetFingerprint: PRESET_FINGERPRINT,
         });

         expect(result.ok).toBe(true);
         if (!result.ok) throw new Error("expected ok result");
         expect(result.data?.teamFormationAnnouncement).toBeNull();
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

   describe("acceptTeamFormationAnnouncementAction", () => {
      it("accepts a pending announcement and revalidates pages", async () => {
         vi.mocked(
            announcementRepo.acceptPendingTeamFormationAnnouncement
         ).mockResolvedValue({ ok: true });

         const result = await acceptTeamFormationAnnouncementAction({
            challengeId: "chal-1",
         });

         expect(result).toEqual({ ok: true });
         expect(
            announcementRepo.acceptPendingTeamFormationAnnouncement
         ).toHaveBeenCalledWith("chal-1");
         expect(revalidatePath).toHaveBeenCalledWith("/challenge/chal-1");
         expect(revalidatePath).toHaveBeenCalledWith("/admin/announcements");
      });

      it("passes through roster errors", async () => {
         vi.mocked(
            announcementRepo.acceptPendingTeamFormationAnnouncement
         ).mockResolvedValue({
            ok: false,
            code: "ROSTER_INCOMPLETE",
            message:
               "Team roster changed; team formation is not complete anymore.",
         });

         const result = await acceptTeamFormationAnnouncementAction({
            challengeId: "chal-1",
         });

         expect(result).toEqual({
            ok: false,
            code: "ROSTER_INCOMPLETE",
            message:
               "Team roster changed; team formation is not complete anymore.",
         });
      });

      it("rejects invalid input before accepting", async () => {
         const result = await acceptTeamFormationAnnouncementAction({
            challengeId: "",
         });

         expect(result).toMatchObject({ ok: false, code: "INVALID_INPUT" });
         expect(
            announcementRepo.acceptPendingTeamFormationAnnouncement
         ).not.toHaveBeenCalled();
      });

      it("requires admin access", async () => {
         vi.mocked(requireAdminModule.requireAdminUser).mockRejectedValue(
            new requireAdminModule.AdminAccessError("forbidden")
         );

         const result = await acceptTeamFormationAnnouncementAction({
            challengeId: "chal-1",
         });

         expect(result).toMatchObject({ ok: false, code: "FORBIDDEN" });
         expect(
            announcementRepo.acceptPendingTeamFormationAnnouncement
         ).not.toHaveBeenCalled();
      });

      it("maps unexpected repository failures", async () => {
         vi.mocked(
            announcementRepo.acceptPendingTeamFormationAnnouncement
         ).mockRejectedValue(new Error("db down"));

         const result = await acceptTeamFormationAnnouncementAction({
            challengeId: "chal-1",
         });

         expect(result).toMatchObject({ ok: false, code: "ACCEPT_FAILED" });
      });
   });

   describe("declineTeamFormationAnnouncementAction", () => {
      it("declines the pending announcement and revalidates pages", async () => {
         vi.mocked(
            announcementRepo.declinePendingTeamFormationAnnouncement
         ).mockResolvedValue({ declined: true });

         const result = await declineTeamFormationAnnouncementAction({
            challengeId: "chal-1",
         });

         expect(result).toEqual({ ok: true });
         expect(
            announcementRepo.declinePendingTeamFormationAnnouncement
         ).toHaveBeenCalledWith("chal-1");
         expect(revalidatePath).toHaveBeenCalledWith("/challenge/chal-1");
         expect(revalidatePath).toHaveBeenCalledWith("/admin/announcements");
      });

      it("rejects invalid input before declining", async () => {
         const result = await declineTeamFormationAnnouncementAction({
            challengeId: "",
         });

         expect(result).toMatchObject({ ok: false, code: "INVALID_INPUT" });
         expect(
            announcementRepo.declinePendingTeamFormationAnnouncement
         ).not.toHaveBeenCalled();
      });

      it("requires admin access", async () => {
         vi.mocked(requireAdminModule.requireAdminUser).mockRejectedValue(
            new requireAdminModule.AdminAccessError("forbidden")
         );

         const result = await declineTeamFormationAnnouncementAction({
            challengeId: "chal-1",
         });

         expect(result).toMatchObject({ ok: false, code: "FORBIDDEN" });
         expect(
            announcementRepo.declinePendingTeamFormationAnnouncement
         ).not.toHaveBeenCalled();
      });

      it("maps unexpected repository failures", async () => {
         vi.mocked(
            announcementRepo.declinePendingTeamFormationAnnouncement
         ).mockRejectedValue(new Error("db down"));

         const result = await declineTeamFormationAnnouncementAction({
            challengeId: "chal-1",
         });

         expect(result).toMatchObject({ ok: false, code: "DECLINE_FAILED" });
      });
   });
});

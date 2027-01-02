"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { cacheTags, invalidateTags } from "@/core/cache";
import { createLogger, logEvents } from "@/core/observability/logger";
import {
   AdminAccessError,
   requireAdminUser,
} from "@/features/auth/api/require-admin";
import {
   applyAutoTeamPreset,
   getAutoTeamPlanContext,
} from "@/features/challenges/data/auto-team.repository";
import {
   acceptPendingTeamFormationAnnouncement,
   createPendingTeamFormationAnnouncement,
   declinePendingTeamFormationAnnouncement,
   getPendingTeamFormationAnnouncement,
   type PendingTeamFormationAnnouncement,
} from "@/features/announcements/data/announcement.repository";
import { buildChallengeAnnouncementVars } from "@/features/announcements/data/announcement-vars";
import {
   buildAutoTeamPlan,
   canAutoCreateTeams,
   getAutoTeamPresetFingerprint,
   isAutoTeamFormatSupported,
   type AutoTeamCandidateInput,
   type AutoTeamEligibleFormat,
   type AutoTeamPreset,
} from "@/features/challenges/domain/auto-team-creation";

const logger = createLogger("challenge.auto-team");

const getAutoTeamPresetsSchema = z.object({
   challengeId: z.string().min(1),
});

const applyAutoTeamPresetSchema = z.object({
   challengeId: z.string().min(1),
   presetIndex: z.number().int().min(0),
   format: z.enum(["TEAM_VS_TEAM", "DUOS"]),
   presetFingerprint: z.string().min(1),
});

const acceptTeamFormationAnnouncementSchema = z.object({
   challengeId: z.string().min(1),
});

const declineTeamFormationAnnouncementSchema = z.object({
   challengeId: z.string().min(1),
});

export type AutoTeamActionResult<T = undefined> =
   { ok: true; data?: T } | { ok: false; code: string; message: string };

export type AutoTeamPresetsResultData = {
   challengeId: string;
   format: AutoTeamEligibleFormat;
   presets: AutoTeamPreset[];
   teamColors: Array<{ teamId: string; color: string | null }>;
   candidates: AutoTeamCandidateInput[];
   pendingTeamFormationAnnouncement: PendingTeamFormationAnnouncement | null;
};

export type ApplyAutoTeamPresetResultData = {
   teamFormationAnnouncement: PendingTeamFormationAnnouncement | null;
};

/**
 * Loads the auto team creation presets for a challenge. Admin-only.
 */
export async function getAutoTeamPresetsAction(
   input: z.infer<typeof getAutoTeamPresetsSchema>
): Promise<AutoTeamActionResult<AutoTeamPresetsResultData>> {
   try {
      const admin = await requireAdminUser();
      const parsed = getAutoTeamPresetsSchema.safeParse(input);

      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message: parsed.error.issues[0]?.message ?? "Invalid input.",
         };
      }

      const context = await getAutoTeamPlanContext({
         challengeId: parsed.data.challengeId,
      });

      if (!isAutoTeamFormatSupported(context.format)) {
         return {
            ok: false,
            code: "UNSUPPORTED_FORMAT",
            message:
               "Auto team creation is only available for Team vs Team and Duos challenges.",
         };
      }

      if (
         !canAutoCreateTeams({
            status: context.status,
            resultsLockedAt: context.resultsLockedAt,
         })
      ) {
         return {
            ok: false,
            code: "NOT_ALLOWED",
            message:
               "Auto team creation is only available before results are locked.",
         };
      }

      const presets = buildAutoTeamPlan({
         format: context.format as AutoTeamEligibleFormat,
         candidates: context.candidates,
         teams: context.teams,
      });
      const pendingTeamFormationAnnouncement =
         await getPendingTeamFormationAnnouncement(parsed.data.challengeId);

      logger.info(logEvents.autoTeamPresetsRequested, {
         context: {
            challengeId: context.challengeId,
            presetCount: presets.length,
            adminId: admin.id,
         },
      });

      return {
         ok: true,
         data: {
            challengeId: context.challengeId,
            format: context.format,
            presets,
            teamColors: context.teamColors,
            candidates: context.candidates,
            pendingTeamFormationAnnouncement,
         },
      };
   } catch (error) {
      if (error instanceof AdminAccessError) {
         return {
            ok: false,
            code: "FORBIDDEN",
            message: "Admin access required.",
         };
      }

      logger.error(logEvents.autoTeamPresetsRequested, {
         context: { challengeId: input?.challengeId },
         error,
      });

      return {
         ok: false,
         code: "AUTO_TEAM_FAILED",
         message: "Failed to load auto team presets.",
      };
   }
}

/**
 * Applies a previously generated preset by assigning the preset's
 * participants to their teams. Admin-only.
 */
export async function applyAutoTeamPresetAction(
   input: z.infer<typeof applyAutoTeamPresetSchema>
): Promise<AutoTeamActionResult<ApplyAutoTeamPresetResultData>> {
   try {
      const admin = await requireAdminUser();
      const parsed = applyAutoTeamPresetSchema.safeParse(input);

      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message: parsed.error.issues[0]?.message ?? "Invalid input.",
         };
      }

      const context = await getAutoTeamPlanContext({
         challengeId: parsed.data.challengeId,
      });

      if (!isAutoTeamFormatSupported(context.format)) {
         return {
            ok: false,
            code: "UNSUPPORTED_FORMAT",
            message:
               "Auto team creation is only available for Team vs Team and Duos challenges.",
         };
      }

      if (context.format !== parsed.data.format) {
         return {
            ok: false,
            code: "STALE_PRESET",
            message:
               "The challenge format changed. Reload auto team presets and try again.",
         };
      }

      if (
         !canAutoCreateTeams({
            status: context.status,
            resultsLockedAt: context.resultsLockedAt,
         })
      ) {
         return {
            ok: false,
            code: "NOT_ALLOWED",
            message:
               "Auto team creation is only available before results are locked.",
         };
      }

      const presets = buildAutoTeamPlan({
         format: context.format,
         candidates: context.candidates,
         teams: context.teams,
      });

      if (
         parsed.data.presetIndex < 0 ||
         parsed.data.presetIndex >= presets.length
      ) {
         return {
            ok: false,
            code: "INVALID_PRESET",
            message: "Preset index is out of range.",
         };
      }

      const preset = presets[parsed.data.presetIndex]!;
      if (
         getAutoTeamPresetFingerprint(preset) !== parsed.data.presetFingerprint
      ) {
         return {
            ok: false,
            code: "STALE_PRESET",
            message:
               "Auto team proposals have changed. Reload the presets and try again.",
         };
      }

      const assigned = await applyAutoTeamPreset({
         challengeId: parsed.data.challengeId,
         preset,
         admin: {
            id: admin.id,
            username: admin.username,
         },
      });

      invalidateTags([
         cacheTags.challengeScoreboard(parsed.data.challengeId),
         ...assigned.assigned.map((entry) =>
            cacheTags.participantCockpit(entry.userId, parsed.data.challengeId)
         ),
      ]);

      revalidatePath(`/challenge/${parsed.data.challengeId}`);
      revalidatePath("/challenges");
      revalidatePath("/");

      let teamFormationAnnouncement: PendingTeamFormationAnnouncement | null =
         null;
      if (assigned.teamFormationDone) {
         try {
            const vars = await buildChallengeAnnouncementVars(
               parsed.data.challengeId,
               "TEAM_FORMATION_DONE"
            );
            if (vars) {
               teamFormationAnnouncement =
                  await createPendingTeamFormationAnnouncement({
                     challengeId: parsed.data.challengeId,
                     vars,
                     format: parsed.data.format,
                  });
            }
         } catch {
            teamFormationAnnouncement = null;
         }
      }

      logger.info(logEvents.autoTeamPresetApplied, {
         context: {
            challengeId: parsed.data.challengeId,
            presetId: preset.id,
            adminId: admin.id,
            assignedCount: assigned.assigned.length,
         },
      });

      return {
         ok: true,
         data: { teamFormationAnnouncement },
      };
   } catch (error) {
      if (error instanceof AdminAccessError) {
         return {
            ok: false,
            code: "FORBIDDEN",
            message: "Admin access required.",
         };
      }

      logger.error(logEvents.autoTeamPresetApplied, {
         context: { challengeId: input?.challengeId },
         error,
      });

      return {
         ok: false,
         code: "AUTO_TEAM_FAILED",
         message: "Failed to apply the auto team preset.",
      };
   }
}

/**
 * Releases the pending team-formation announcement immediately (or after its
 * cooldown). Admin-only; re-validates that the roster is still complete.
 */
export async function acceptTeamFormationAnnouncementAction(
   input: z.infer<typeof acceptTeamFormationAnnouncementSchema>
): Promise<AutoTeamActionResult> {
   try {
      const admin = await requireAdminUser();
      const parsed = acceptTeamFormationAnnouncementSchema.safeParse(input);

      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message: parsed.error.issues[0]?.message ?? "Invalid input.",
         };
      }

      const result = await acceptPendingTeamFormationAnnouncement(
         parsed.data.challengeId
      );
      if (!result.ok) return result;

      revalidatePath(`/challenge/${parsed.data.challengeId}`);
      revalidatePath("/admin/announcements");

      logger.info(logEvents.autoTeamAnnouncementAccepted, {
         context: {
            challengeId: parsed.data.challengeId,
            adminId: admin.id,
         },
      });

      return { ok: true };
   } catch (error) {
      if (error instanceof AdminAccessError) {
         return {
            ok: false,
            code: "FORBIDDEN",
            message: "Admin access required.",
         };
      }

      logger.error(logEvents.autoTeamAnnouncementAccepted, {
         context: { challengeId: input?.challengeId },
         error,
      });

      return {
         ok: false,
         code: "ACCEPT_FAILED",
         message: "Failed to accept the team formation announcement.",
      };
   }
}

/**
 * Cancels the pending team-formation announcement. Admin-only; teams remain
 * as assigned. The row is deleted so a future formation can enqueue again.
 */
export async function declineTeamFormationAnnouncementAction(
   input: z.infer<typeof declineTeamFormationAnnouncementSchema>
): Promise<AutoTeamActionResult> {
   try {
      const admin = await requireAdminUser();
      const parsed = declineTeamFormationAnnouncementSchema.safeParse(input);

      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message: parsed.error.issues[0]?.message ?? "Invalid input.",
         };
      }

      const result = await declinePendingTeamFormationAnnouncement(
         parsed.data.challengeId
      );

      revalidatePath(`/challenge/${parsed.data.challengeId}`);
      revalidatePath("/admin/announcements");

      logger.info(logEvents.autoTeamAnnouncementDeclined, {
         context: {
            challengeId: parsed.data.challengeId,
            adminId: admin.id,
            declined: result.declined,
         },
      });

      return { ok: true };
   } catch (error) {
      if (error instanceof AdminAccessError) {
         return {
            ok: false,
            code: "FORBIDDEN",
            message: "Admin access required.",
         };
      }

      logger.error(logEvents.autoTeamAnnouncementDeclined, {
         context: { challengeId: input?.challengeId },
         error,
      });

      return {
         ok: false,
         code: "DECLINE_FAILED",
         message: "Failed to decline the team formation announcement.",
      };
   }
}

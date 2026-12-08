"use server";

import { revalidatePath } from "next/cache";

import { toClientError } from "@/core/errors/to-client-error";
import {
   AdminAccessError,
   requireAdminUser,
} from "@/features/auth/api/require-admin";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";

import {
   countPlatformFeedbackResponses,
   createChallengeFeedbackVersion,
   createPlatformFeedback,
   deletePlatformFeedback,
   getPlatformFeedbackResults,
   getPlatformFeedbackStatus,
   PlatformFeedbackError,
   setPlatformFeedbackStatus,
   updatePlatformFeedback,
} from "../data/platform-feedback.repository";
import {
   createPlatformFeedbackSchema,
   getPlatformFeedbackResponsesSchema,
   platformFeedbackIdSchema,
   setPlatformFeedbackStatusSchema,
   updatePlatformFeedbackSchema,
} from "../domain/platform-feedback.schema";
import { isValidStatusTransition } from "../domain/platform-feedback.rules";
import type {
   PlatformFeedbackResults,
   PlatformFeedbackStatusValue,
} from "../domain/platform-feedback.types";

export type PlatformFeedbackActionResult<T = undefined> =
   { ok: true; data?: T } | { ok: false; code: string; message: string };

const FEATURE_DISABLED: PlatformFeedbackActionResult<never> = {
   ok: false,
   code: "FEATURE_DISABLED",
   message: "Platform feedback is currently disabled.",
};

function toActionError(
   error: unknown,
   scope: string,
   defaultCode: string,
   defaultMessage: string
): PlatformFeedbackActionResult<never> {
   if (error instanceof AdminAccessError) {
      return { ok: false, code: "FORBIDDEN", message: error.message };
   }
   if (error instanceof PlatformFeedbackError) {
      return { ok: false, code: error.code, message: error.message };
   }

   const clientError = toClientError(error, {
      scope,
      defaultCode,
      defaultMessage,
   });

   return {
      ok: false,
      code: clientError.code,
      message: clientError.message,
   };
}

export async function createPlatformFeedbackAction(
   input: unknown
): Promise<PlatformFeedbackActionResult<{ id: string }>> {
   try {
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.platformForm))) {
         return FEATURE_DISABLED;
      }

      const admin = await requireAdminUser();
      const parsed = createPlatformFeedbackSchema.safeParse(input);

      if (!parsed.success) {
         return {
            ok: false,
            code: "VALIDATION_ERROR",
            message:
               parsed.error.issues[0]?.message ?? "Invalid feedback form.",
         };
      }

      const form = await createPlatformFeedback({
         ...parsed.data,
         createdById: admin.id,
      });

      revalidatePath("/admin/feedback");
      revalidatePath("/");

      return { ok: true, data: { id: form.id } };
   } catch (error) {
      return toActionError(
         error,
         "admin.platform_feedback.create",
         "CREATE_FAILED",
         "Failed to create the feedback form."
      );
   }
}

export async function updatePlatformFeedbackAction(
   input: unknown
): Promise<PlatformFeedbackActionResult<{ id: string }>> {
   try {
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.platformForm))) {
         return FEATURE_DISABLED;
      }

      await requireAdminUser();
      const parsed = updatePlatformFeedbackSchema.safeParse(input);

      if (!parsed.success) {
         return {
            ok: false,
            code: "VALIDATION_ERROR",
            message:
               parsed.error.issues[0]?.message ?? "Invalid feedback form.",
         };
      }

      const hasResponses =
         (await countPlatformFeedbackResponses(parsed.data.id)) > 0;

      if (hasResponses && parsed.data.questions) {
         return {
            ok: false,
            code: "STRUCTURE_LOCKED",
            message:
               "Questions cannot be changed after the first response. You can still edit the title, description, and strict setting.",
         };
      }

      await updatePlatformFeedback({
         id: parsed.data.id,
         title: parsed.data.title,
         description: parsed.data.description,
         isStrict: parsed.data.isStrict,
         questions: hasResponses ? undefined : parsed.data.questions,
      });

      revalidatePath("/admin/feedback");
      revalidatePath("/");

      return { ok: true, data: { id: parsed.data.id } };
   } catch (error) {
      if (
         error instanceof PlatformFeedbackError &&
         error.code === "STRUCTURE_LOCKED"
      ) {
         return {
            ok: false,
            code: "STRUCTURE_LOCKED",
            message: error.message,
         };
      }

      return toActionError(
         error,
         "admin.platform_feedback.update",
         "UPDATE_FAILED",
         "Failed to update the feedback form."
      );
   }
}

export async function deletePlatformFeedbackAction(
   input: unknown
): Promise<PlatformFeedbackActionResult> {
   try {
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.platformForm))) {
         return FEATURE_DISABLED;
      }

      await requireAdminUser();
      const parsed = platformFeedbackIdSchema.safeParse(input);

      if (!parsed.success) {
         return {
            ok: false,
            code: "VALIDATION_ERROR",
            message: "Invalid feedback form id.",
         };
      }

      await deletePlatformFeedback(parsed.data.id);

      revalidatePath("/admin/feedback");
      revalidatePath("/");

      return { ok: true };
   } catch (error) {
      return toActionError(
         error,
         "admin.platform_feedback.delete",
         "DELETE_FAILED",
         "Failed to delete the feedback form."
      );
   }
}

export async function setPlatformFeedbackStatusAction(
   input: unknown
): Promise<PlatformFeedbackActionResult> {
   try {
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.platformForm))) {
         return FEATURE_DISABLED;
      }

      await requireAdminUser();
      const parsed = setPlatformFeedbackStatusSchema.safeParse(input);

      if (!parsed.success) {
         return {
            ok: false,
            code: "VALIDATION_ERROR",
            message: "Invalid feedback status update.",
         };
      }

      const current = await getPlatformFeedbackStatus(parsed.data.id);

      if (!current) {
         return {
            ok: false,
            code: "NOT_FOUND",
            message: "This feedback form no longer exists.",
         };
      }

      if (
         !isValidStatusTransition(
            current as PlatformFeedbackStatusValue,
            parsed.data.status
         )
      ) {
         return {
            ok: false,
            code: "INVALID_TRANSITION",
            message: "That status change is not allowed.",
         };
      }

      await setPlatformFeedbackStatus(parsed.data.id, parsed.data.status);

      revalidatePath("/admin/feedback");
      revalidatePath("/");

      return { ok: true };
   } catch (error) {
      return toActionError(
         error,
         "admin.platform_feedback.status",
         "STATUS_UPDATE_FAILED",
         "Failed to update the feedback status."
      );
   }
}

export async function createChallengeFeedbackVersionAction(
   input: unknown
): Promise<PlatformFeedbackActionResult<{ id: string }>> {
   try {
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.platformForm))) {
         return FEATURE_DISABLED;
      }

      const admin = await requireAdminUser();
      const parsed = platformFeedbackIdSchema.safeParse(input);

      if (!parsed.success) {
         return {
            ok: false,
            code: "VALIDATION_ERROR",
            message: "Invalid feedback form id.",
         };
      }

      const cloned = await createChallengeFeedbackVersion({
         sourceFormId: parsed.data.id,
         createdById: admin.id,
      });

      revalidatePath("/admin/feedback");
      revalidatePath("/");

      return { ok: true, data: { id: cloned.id } };
   } catch (error) {
      return toActionError(
         error,
         "admin.platform_feedback.clone_challenge",
         "CLONE_FAILED",
         "Failed to create a new challenge feedback version."
      );
   }
}

export async function getPlatformFeedbackResponsesAction(
   input: unknown
): Promise<PlatformFeedbackActionResult<PlatformFeedbackResults>> {
   try {
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.platformForm))) {
         return FEATURE_DISABLED;
      }

      await requireAdminUser();
      const parsed = getPlatformFeedbackResponsesSchema.safeParse(input);

      if (!parsed.success) {
         return {
            ok: false,
            code: "VALIDATION_ERROR",
            message: "Invalid feedback form id.",
         };
      }

      const results = await getPlatformFeedbackResults(parsed.data.id, {
         challengeId: parsed.data.challengeId,
      });

      return { ok: true, data: results };
   } catch (error) {
      return toActionError(
         error,
         "admin.platform_feedback.responses",
         "LOAD_RESPONSES_FAILED",
         "Failed to load feedback responses."
      );
   }
}

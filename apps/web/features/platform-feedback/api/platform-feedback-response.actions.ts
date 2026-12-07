"use server";

import { cookies } from "next/headers";

import { toClientError } from "@/core/errors/to-client-error";
import {
   AuthError,
   requireSessionUser,
} from "@/features/auth/api/require-session";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";

import {
   dismissPlatformFeedback,
   PlatformFeedbackError,
   submitPlatformFeedbackResponse,
} from "../data/platform-feedback.repository";
import {
   MAX_SESSION_DISMISSALS,
   platformFeedbackDismissCookieName,
   selectDismissedCookiesToEvict,
} from "../domain/platform-feedback-cookies";
import {
   platformFeedbackIdSchema,
   submitPlatformFeedbackSchema,
} from "../domain/platform-feedback.schema";

export type PlatformFeedbackResponseActionResult = {
   ok: boolean;
   code?: string;
   message?: string;
};

const FEATURE_DISABLED = {
   ok: false,
   code: "FEATURE_DISABLED",
   message: "Platform feedback is currently disabled.",
} as const;

function toActionError(
   error: unknown,
   scope: string,
   defaultCode: string,
   defaultMessage: string
): PlatformFeedbackResponseActionResult {
   if (error instanceof AuthError) {
      return { ok: false, code: "UNAUTHORIZED", message: error.message };
   }

   if (error instanceof PlatformFeedbackError) {
      return { ok: false, code: error.code, message: error.message };
   }

   const clientError = toClientError(error, {
      scope,
      defaultCode,
      defaultMessage,
   });

   return { ok: false, code: clientError.code, message: clientError.message };
}

export async function submitPlatformFeedbackResponseAction(
   input: unknown
): Promise<PlatformFeedbackResponseActionResult> {
   try {
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.platformForm))) {
         return FEATURE_DISABLED;
      }

      const user = await requireSessionUser();
      const parsed = submitPlatformFeedbackSchema.safeParse(input);

      if (!parsed.success) {
         return {
            ok: false,
            code: "VALIDATION_ERROR",
            message:
               parsed.error.issues[0]?.message ?? "Invalid feedback answers.",
         };
      }

      await submitPlatformFeedbackResponse({
         formId: parsed.data.formId,
         userId: user.id,
         answers: parsed.data.answers,
      });

      return { ok: true };
   } catch (error) {
      return toActionError(
         error,
         "platform_feedback.submit",
         "SUBMIT_FAILED",
         "Could not submit feedback. Please try again."
      );
   }
}

export async function dismissPlatformFeedbackAction(
   input: unknown
): Promise<PlatformFeedbackResponseActionResult> {
   try {
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.platformForm))) {
         return FEATURE_DISABLED;
      }

      const user = await requireSessionUser();
      const parsed = platformFeedbackIdSchema.safeParse(input);

      if (!parsed.success) {
         return {
            ok: false,
            code: "VALIDATION_ERROR",
            message: "Invalid feedback form id.",
         };
      }

      const dismissed = await dismissPlatformFeedback({
         formId: parsed.data.id,
         userId: user.id,
      });

      // Submission is permanent; only a successful dismissal gets a cookie.
      if (dismissed !== null) {
         const cookieStore = await cookies();
         const incomingName = platformFeedbackDismissCookieName(parsed.data.id);
         const allCookies = cookieStore.getAll();
         const cookiesToEvict = selectDismissedCookiesToEvict(
            allCookies,
            incomingName,
            MAX_SESSION_DISMISSALS
         );

         for (const cookieName of cookiesToEvict) {
            cookieStore.delete(cookieName);
         }

         cookieStore.set({
            name: incomingName,
            value: String(Date.now()),
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            secure: process.env.NODE_ENV === "production",
            // No maxAge/expires: best-effort browser-session cookie.
         });
      }

      return { ok: true };
   } catch (error) {
      return toActionError(
         error,
         "platform_feedback.dismiss",
         "DISMISS_FAILED",
         "Could not close the feedback form."
      );
   }
}

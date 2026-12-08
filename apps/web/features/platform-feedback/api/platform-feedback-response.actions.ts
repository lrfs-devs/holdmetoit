"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { cacheTags, invalidateTags } from "@/core/cache";
import { prisma } from "@/core/db";
import { getServerEnv } from "@/core/env/server";
import { toClientError } from "@/core/errors/to-client-error";
import { createLogger, logEvents } from "@/core/observability/logger";
import {
   ParticipantAccessError,
   requireOwnedParticipant,
} from "@/features/auth/api/require-participant";
import {
   AuthError,
   requireSessionUser,
} from "@/features/auth/api/require-session";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";
import { buildDynamicChallengeFeedbackEmbed } from "@/features/wrapped/domain/challenge-feedback-embed";
import { sendChallengeFeedbackToDiscord } from "@/features/wrapped/data/challenge-feedback.service";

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
   dismissPlatformFeedbackSchema,
   submitPlatformFeedbackSchema,
} from "../domain/platform-feedback.schema";

const logger = createLogger("platform_feedback");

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

   if (error instanceof ParticipantAccessError) {
      return { ok: false, code: error.code, message: error.message };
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

      const challengeId = parsed.data.challengeId;
      let challengeTitle = "Challenge";

      if (challengeId) {
         const participant = await requireOwnedParticipant(
            user.id,
            challengeId
         );
         challengeTitle =
            participant.challenge?.title ??
            (
               await prisma.challenge.findUnique({
                  where: { id: challengeId },
                  select: { title: true },
               })
            )?.title ??
            "Challenge";
      }

      const result = await submitPlatformFeedbackResponse({
         formId: parsed.data.formId,
         userId: user.id,
         challengeId,
         answers: parsed.data.answers,
      });

      if (challengeId) {
         invalidateTags([cacheTags.challengeScoreboard(challengeId)]);
         revalidatePath(`/challenge/${challengeId}`);
         revalidatePath("/");

         // Fail-soft Discord notification for challenge feedback submissions.
         try {
            const embed = buildDynamicChallengeFeedbackEmbed({
               challengeId,
               challengeTitle,
               formTitle: result.formTitle,
               appUrl: getServerEnv().AUTH_URL,
               answers: result.submittedAnswers,
               reporter: {
                  userId: user.id,
                  displayName: user.displayName ?? user.name ?? null,
                  username: user.username ?? user.name ?? null,
                  discordId: user.discordId ?? null,
               },
            });
            const discordResult = await sendChallengeFeedbackToDiscord(embed);
            if (!discordResult.success) {
               logger.warn(logEvents.feedbackDiscordDispatchFailed, {
                  context: {
                     challengeId,
                     userId: user.id,
                     formId: parsed.data.formId,
                     discordError: discordResult.error,
                  },
               });
            }
         } catch (discordError) {
            logger.warn(logEvents.feedbackDiscordDispatchFailed, {
               context: {
                  challengeId,
                  userId: user.id,
                  formId: parsed.data.formId,
                  error:
                     discordError instanceof Error
                        ? discordError.message
                        : String(discordError),
               },
            });
         }
      }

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
      const parsed = dismissPlatformFeedbackSchema.safeParse(input);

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
         challengeId: parsed.data.challengeId,
      });

      // Submission is permanent; only a successful dismissal gets a cookie.
      if (dismissed !== null) {
         const cookieStore = await cookies();
         const incomingName = platformFeedbackDismissCookieName(
            parsed.data.id,
            parsed.data.challengeId
         );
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

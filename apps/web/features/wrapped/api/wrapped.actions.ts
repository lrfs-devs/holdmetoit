"use server";

import { toClientError } from "@/core/errors";
import { prisma } from "@/core/db";
import { createLogger, logEvents } from "@/core/observability/logger";
import {
   AuthError,
   requireSessionUser,
} from "@/features/auth/api/require-session";
import {
   ParticipantAccessError,
   requireOwnedParticipant,
} from "@/features/auth/api/require-participant";
import { isWrappedWindowExpired } from "@/features/wrapped/domain/wrapped";

const logger = createLogger("wrapped");

export type WrappedActionResult =
   { ok: true } | { ok: false; code: string; message: string };

/**
 * Shared implementation for the two seen-marking flows. `auto` mirrors the
 * 3-day page-load check: it only flips the flag once the wrapped window has
 * actually expired.
 */
async function markSeen(
   challengeId: string,
   mode: "manual" | "auto"
): Promise<WrappedActionResult> {
   try {
      const user = await requireSessionUser();
      const participant = await requireOwnedParticipant(user.id, challengeId);

      if (mode === "auto") {
         const challenge = await prisma.challenge.findUnique({
            where: { id: challengeId },
            select: { resultsLockedAt: true },
         });

         if (!challenge || !isWrappedWindowExpired(challenge.resultsLockedAt)) {
            return { ok: true };
         }
      }

      if (!participant.isWrappedSeen) {
         await prisma.challengeParticipant.update({
            where: { id: participant.id },
            data: { isWrappedSeen: true },
         });
      }

      logger.info(
         mode === "auto" ? logEvents.wrappedAutoSeen : logEvents.wrappedSeen,
         {
            context: {
               challengeId,
               userId: user.id,
               participantId: participant.id,
            },
         }
      );

      return { ok: true };
   } catch (error) {
      if (error instanceof AuthError) {
         return { ok: false, code: "UNAUTHORIZED", message: error.message };
      }
      if (error instanceof ParticipantAccessError) {
         return { ok: false, code: error.code, message: error.message };
      }

      const clientError = toClientError(error, {
         scope: "wrapped.mark_seen",
         event: logEvents.wrappedSeen,
         context: { challengeId, mode },
         defaultCode: "WRAPPED_MARK_FAILED",
         defaultMessage: "Failed to update the wrapped status.",
      });

      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

/**
 * Marks the wrapped as seen (fired when the viewer reaches the feedback slide).
 */
export async function markWrappedSeenAction(
   challengeId: string
): Promise<WrappedActionResult> {
   return markSeen(challengeId, "manual");
}

/**
 * Page-load auto-seen check: if the viewer still hasn't seen the wrapped three
 * days after the results were locked, mark it seen so it stops resurfacing.
 */
export async function markWrappedSeenIfExpiredAction(
   challengeId: string
): Promise<WrappedActionResult> {
   return markSeen(challengeId, "auto");
}

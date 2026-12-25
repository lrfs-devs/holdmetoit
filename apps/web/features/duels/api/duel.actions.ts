"use server";

import { prisma } from "@/core/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isRetryableTransactionError } from "@/core/db/transaction-retry";
import { toClientError } from "@/core/errors";
import { requireSessionUser } from "@/features/auth/api/require-session";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";
import { getEffectiveYptSettingsStrict } from "@/features/ypt-settings/data/ypt-settings.repository";
import {
   findDuelChallengerId,
   listIncomingDuelInvites,
   listOutgoingDuelInvites,
   userExists,
   type DuelActionResult,
   type DuelInviteListItem,
} from "../data/duel.repository";
import {
   acceptDuel,
   cancelDuel,
   declineDuel,
   sendDuelInvite,
} from "../data/duel.service";
import { describeDuelDenial } from "../domain/duel-denials";
import type { DuelInviteOutcome } from "../domain/duel-invite";
import { validateDuelTerms } from "../domain/duel-terms";

/**
 * 1v1 duel server actions (#159).
 *
 * Security model (same as the friends actions):
 * - The ACTING user always comes from the session, never from client input.
 *   Actions take only the other person's id or the invite's id, so one user
 *   can never act as another.
 * - Input is validated with Zod and the domain's own term rules; unknown
 *   fields are ignored.
 * - Business rules live in the pure domain layer and the repository's
 *   Serializable transactions; these actions only wire auth, the feature flag,
 *   validation, messaging and revalidation together.
 */

const idSchema = z.string().trim().min(1).max(64);

const sendSchema = z.object({
   userId: idSchema,
   durationDays: z.number().int(),
   targetSeconds: z.number().int(),
   title: z.string().max(200).nullish(),
});

const respondSchema = z.object({ duelId: idSchema });

export type DuelActionResultDto =
   | {
        ok: true;
        outcome: DuelInviteOutcome;
        duelId: string;
        /** Set when an invite was accepted: the arena that now exists. */
        challengeId: string | null;
     }
   | { ok: false; code: string; message: string; availableAt?: Date };

export interface DuelInvitesOverview {
   incoming: DuelInviteListItem[];
   outgoing: DuelInviteListItem[];
}

const EMPTY_OVERVIEW: DuelInvitesOverview = { incoming: [], outgoing: [] };

/** Kill switch (`duels_v1`): every duel action checks it first. */
const FEATURE_DISABLED = {
   ok: false,
   code: "FEATURE_DISABLED",
   message: "Duels are currently unavailable.",
} as const;

const INVALID_INPUT = {
   ok: false,
   code: "INVALID_INPUT",
   message: "That request wasn't valid. Please try again.",
} as const;

function toFailure(error: unknown, scope: string) {
   const isAuthError =
      typeof error === "object" &&
      error !== null &&
      (error as { name?: unknown }).name === "AuthError";

   // The database asked us to retry and we ran out of attempts: heavy
   // simultaneous activity, not a bug. Say so instead of "something broke".
   if (isRetryableTransactionError(error)) {
      return {
         ok: false as const,
         code: "BUSY_TRY_AGAIN",
         message:
            "That took too long because of other activity. Please try again.",
      };
   }

   const clientError = toClientError(error, {
      scope,
      defaultCode: "DUEL_ACTION_FAILED",
      defaultMessage: "We couldn't update your duels. Please try again.",
      // Signed-out callers are expected traffic, not an error worth alerting on.
      log: !isAuthError,
   });

   return {
      ok: false as const,
      code: isAuthError ? "UNAUTHORIZED" : clientError.code,
      message: clientError.message,
   };
}

function toDto(result: DuelActionResult, now: Date): DuelActionResultDto {
   if (!result.ok) {
      const denial = describeDuelDenial(result.reason, {
         availableAt: result.availableAt,
         now,
      });
      return {
         ok: false,
         code: denial.code,
         message: denial.message,
         ...(result.availableAt ? { availableAt: result.availableAt } : {}),
      };
   }

   revalidatePath("/duels");
   return {
      ok: true,
      outcome: result.outcome,
      duelId: result.duelId,
      challengeId: result.challengeId,
   };
}

/** Challenge a friend to a 1v1 duel. */
export async function sendDuelInviteAction(
   input: unknown
): Promise<DuelActionResultDto> {
   try {
      const actor = await requireSessionUser();
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.duels))) {
         return FEATURE_DISABLED;
      }

      const parsed = sendSchema.safeParse(input);
      if (!parsed.success) return INVALID_INPUT;
      const { userId, durationDays, targetSeconds, title } = parsed.data;

      // Strict: a failed read must not validate against the default cap.
      const settings = await getEffectiveYptSettingsStrict(prisma);
      const terms = validateDuelTerms(
         { durationDays, targetSeconds, title },
         settings.maxCountedDailyStudySeconds
      );
      if (!terms.ok) {
         return { ok: false, code: terms.code, message: terms.message };
      }

      // Self-challenges are rejected by the domain (SELF_DUEL); skip lookups.
      if (userId !== actor.id) {
         if (!(await userExists(userId))) {
            return {
               ok: false,
               code: "USER_NOT_FOUND",
               message: "We couldn't find that user.",
            };
         }
         // During a TARGETED rollout never invite (and DM) someone the
         // feature is not enabled for. Reported neutrally.
         if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.duels, { userId }))) {
            return {
               ok: false,
               code: "DUEL_UNAVAILABLE",
               message: "Unable to send a duel invite to this user.",
            };
         }
      }

      const now = new Date();
      const result = await sendDuelInvite({
         challengerId: actor.id,
         opponentId: userId,
         terms: terms.terms,
         now,
      });
      return toDto(result, now);
   } catch (error) {
      return toFailure(error, "duels.send");
   }
}

async function respond(
   scope: string,
   input: unknown,
   run: (params: {
      duelId: string;
      actorId: string;
      now: Date;
   }) => Promise<DuelActionResult>
): Promise<DuelActionResultDto> {
   try {
      const actor = await requireSessionUser();
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.duels))) {
         return FEATURE_DISABLED;
      }

      const parsed = respondSchema.safeParse(input);
      if (!parsed.success) return INVALID_INPUT;

      // Targeted rollout: accepting enrols both, so both must still have it.
      if (run === acceptDuel) {
         const challengerId = await findDuelChallengerId(
            parsed.data.duelId,
            actor.id
         );
         if (
            challengerId &&
            !(await isFeatureEnabled(FEATURE_FLAG_KEYS.duels, {
               userId: challengerId,
            }))
         ) {
            return {
               ok: false,
               code: "DUEL_UNAVAILABLE",
               message: "This duel invite is no longer available.",
            };
         }
      }

      const now = new Date();
      const result = await run({
         duelId: parsed.data.duelId,
         actorId: actor.id,
         now,
      });
      return toDto(result, now);
   } catch (error) {
      return toFailure(error, scope);
   }
}

/** The challenged person accepts: this creates the duel's arena. */
export async function acceptDuelInviteAction(
   input: unknown
): Promise<DuelActionResultDto> {
   return respond("duels.accept", input, acceptDuel);
}

/** The challenged person declines (starts a 24 hour re-invite cooldown). */
export async function declineDuelInviteAction(
   input: unknown
): Promise<DuelActionResultDto> {
   return respond("duels.decline", input, declineDuel);
}

/** The challenger withdraws their own pending invite. */
export async function cancelDuelInviteAction(
   input: unknown
): Promise<DuelActionResultDto> {
   return respond("duels.cancel", input, cancelDuel);
}

/** The signed-in user's open invites, received and sent. */
export async function getDuelInvitesAction(): Promise<
   | { ok: true; data: DuelInvitesOverview }
   | { ok: false; code: string; message: string; data: DuelInvitesOverview }
> {
   try {
      const user = await requireSessionUser();
      if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.duels))) {
         return { ...FEATURE_DISABLED, data: EMPTY_OVERVIEW };
      }

      const now = new Date();
      const [incoming, outgoing] = await Promise.all([
         listIncomingDuelInvites(user.id, now),
         listOutgoingDuelInvites(user.id, now),
      ]);
      return { ok: true, data: { incoming, outgoing } };
   } catch (error) {
      return { ...toFailure(error, "duels.overview"), data: EMPTY_OVERVIEW };
   }
}

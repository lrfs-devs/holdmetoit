/**
 * Local draft persistence for platform feedback answers.
 *
 * Drafts are scoped by the authenticated user and the form, validated against
 * the current question/option signature, and expire after 30 days. They are
 * best-effort: quota or private-mode failures never break the UI.
 */

const KEY_PREFIX = "hmt_pf_draft_";

export const PLATFORM_FEEDBACK_DRAFT_VERSION = 3;
export const MAX_DRAFT_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type PlatformFeedbackDraftAnswers = Record<string, string>;

interface StoredDraft {
   v: number;
   userId: string;
   formId: string;
   challengeId?: string | null;
   signature: string;
   answers: PlatformFeedbackDraftAnswers;
   savedAt: number;
}

export function platformFeedbackDraftKey(
   userId: string,
   formId: string,
   challengeId?: string | null
): string {
   if (challengeId) {
      return `${KEY_PREFIX}${userId}_${formId}__${challengeId}`;
   }
   return `${KEY_PREFIX}${userId}_${formId}`;
}

/** Question ids embedded in a `questionId:type:optionIds` signature. */
function signatureQuestionIds(signature: string): Set<string> {
   return new Set(
      signature
         .split("|")
         .map((part) => part.split(":")[0])
         .filter((questionId): questionId is string => Boolean(questionId))
   );
}

export function readPlatformFeedbackDraft(
   formId: string,
   userId: string,
   signature: string,
   now = Date.now(),
   challengeId?: string | null
): PlatformFeedbackDraftAnswers | null {
   if (typeof window === "undefined") {
      return null;
   }

   try {
      const raw = window.localStorage.getItem(
         platformFeedbackDraftKey(userId, formId, challengeId)
      );
      if (!raw) {
         return null;
      }

      const parsed = JSON.parse(raw) as Partial<StoredDraft>;
      const matchesScope = challengeId
         ? parsed.challengeId === challengeId
         : !parsed.challengeId;
      const isCurrentDraft =
         parsed.v === PLATFORM_FEEDBACK_DRAFT_VERSION &&
         parsed.userId === userId &&
         parsed.formId === formId &&
         matchesScope &&
         parsed.signature === signature &&
         typeof parsed.savedAt === "number" &&
         now - parsed.savedAt <= MAX_DRAFT_AGE_MS;

      if (!isCurrentDraft) {
         clearPlatformFeedbackDraft(formId, userId, challengeId);
         return null;
      }

      const allowedQuestionIds = signatureQuestionIds(signature);
      const answers: PlatformFeedbackDraftAnswers = {};
      for (const [questionId, value] of Object.entries(parsed.answers ?? {})) {
         if (typeof value === "string" && allowedQuestionIds.has(questionId)) {
            answers[questionId] = value;
         }
      }

      return answers;
   } catch {
      return null;
   }
}

export function writePlatformFeedbackDraft(
   formId: string,
   userId: string,
   signature: string,
   answers: PlatformFeedbackDraftAnswers,
   challengeId?: string | null
): void {
   if (typeof window === "undefined") {
      return;
   }

   try {
      const payload: StoredDraft = {
         v: PLATFORM_FEEDBACK_DRAFT_VERSION,
         userId,
         formId,
         ...(challengeId ? { challengeId } : {}),
         signature,
         answers,
         savedAt: Date.now(),
      };
      window.localStorage.setItem(
         platformFeedbackDraftKey(userId, formId, challengeId),
         JSON.stringify(payload)
      );
   } catch {
      // Quota exceeded or storage restricted — keep the in-memory UI state.
   }
}

export function clearPlatformFeedbackDraft(
   formId: string,
   userId: string,
   challengeId?: string | null
): void {
   if (typeof window === "undefined") {
      return;
   }

   try {
      window.localStorage.removeItem(
         platformFeedbackDraftKey(userId, formId, challengeId)
      );
   } catch {
      // Nothing to recover if storage is unavailable.
   }
}

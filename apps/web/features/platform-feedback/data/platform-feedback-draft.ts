/**
 * Local draft persistence for platform feedback answers.
 *
 * Drafts are scoped by the authenticated user and the form, validated against
 * the current question ids, and expire after 30 days. They are best-effort:
 * quota or private-mode failures never break the UI.
 */

const KEY_PREFIX = "hmt_pf_draft_";

export const PLATFORM_FEEDBACK_DRAFT_VERSION = 2;
export const MAX_DRAFT_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type PlatformFeedbackDraftAnswers = Record<string, string>;

interface StoredDraft {
   v: number;
   userId: string;
   formId: string;
   questionIds: string[];
   answers: PlatformFeedbackDraftAnswers;
   savedAt: number;
}

export function platformFeedbackDraftKey(
   userId: string,
   formId: string
): string {
   return `${KEY_PREFIX}${userId}_${formId}`;
}

function hasSameQuestionSet(
   stored: unknown,
   current: string[]
): stored is string[] {
   if (!Array.isArray(stored) || stored.length !== current.length) {
      return false;
   }

   const currentSet = new Set(current);
   return stored.every(
      (questionId) =>
         typeof questionId === "string" && currentSet.has(questionId)
   );
}

export function readPlatformFeedbackDraft(
   formId: string,
   userId: string,
   questionIds: string[],
   now = Date.now()
): PlatformFeedbackDraftAnswers | null {
   if (typeof window === "undefined") {
      return null;
   }

   try {
      const raw = window.localStorage.getItem(
         platformFeedbackDraftKey(userId, formId)
      );
      if (!raw) {
         return null;
      }

      const parsed = JSON.parse(raw) as Partial<StoredDraft>;
      const isCurrentDraft =
         parsed.v === PLATFORM_FEEDBACK_DRAFT_VERSION &&
         parsed.userId === userId &&
         parsed.formId === formId &&
         hasSameQuestionSet(parsed.questionIds, questionIds) &&
         typeof parsed.savedAt === "number" &&
         now - parsed.savedAt <= MAX_DRAFT_AGE_MS;

      if (!isCurrentDraft) {
         clearPlatformFeedbackDraft(formId, userId);
         return null;
      }

      const answers: PlatformFeedbackDraftAnswers = {};
      for (const [questionId, value] of Object.entries(parsed.answers ?? {})) {
         if (typeof value === "string") {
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
   questionIds: string[],
   answers: PlatformFeedbackDraftAnswers
): void {
   if (typeof window === "undefined") {
      return;
   }

   try {
      const payload: StoredDraft = {
         v: PLATFORM_FEEDBACK_DRAFT_VERSION,
         userId,
         formId,
         questionIds,
         answers,
         savedAt: Date.now(),
      };
      window.localStorage.setItem(
         platformFeedbackDraftKey(userId, formId),
         JSON.stringify(payload)
      );
   } catch {
      // Quota exceeded or storage restricted — keep the in-memory UI state.
   }
}

export function clearPlatformFeedbackDraft(
   formId: string,
   userId: string
): void {
   if (typeof window === "undefined") {
      return;
   }

   try {
      window.localStorage.removeItem(platformFeedbackDraftKey(userId, formId));
   } catch {
      // Nothing to recover if storage is unavailable.
   }
}

import type {
   PlatformFeedbackQuestionDraft,
   PlatformFeedbackStatusValue,
} from "./platform-feedback.types";

export interface SubmissionQuestion {
   id: string;
   prompt: string;
   isRequired: boolean;
}

export interface SubmissionValidationResult {
   valid: boolean;
   errors: Record<string, string>;
}

/**
 * Trims prompts, drops empty rows, and assigns the persisted display order.
 * Pure domain helper (Law L7).
 */
export function normalizeQuestions(questions: PlatformFeedbackQuestionDraft[]) {
   return questions
      .map((question) => ({
         prompt: question.prompt.trim(),
         isRequired: question.isRequired,
      }))
      .filter((question) => question.prompt.length > 0)
      .map((question, index) => ({ ...question, sortOrder: index }));
}

/**
 * Validates that every required question received a non-empty answer.
 * Optional answers are trimmed and may be blank.
 */
export function validateSubmission(
   questions: SubmissionQuestion[],
   answers: Record<string, string>
): SubmissionValidationResult {
   const errors: Record<string, string> = {};

   for (const question of questions) {
      if (question.isRequired && !(answers[question.id] ?? "").trim()) {
         errors[question.id] = "This question is required.";
      }
   }

   return { valid: Object.keys(errors).length === 0, errors };
}

/** Question structure can only be edited before the first response arrives. */
export function canEditStructure(hasResponses: boolean): boolean {
   return !hasResponses;
}

const ALLOWED_TRANSITIONS: Record<
   PlatformFeedbackStatusValue,
   PlatformFeedbackStatusValue[]
> = {
   DRAFT: ["ACTIVE"],
   ACTIVE: ["CLOSED", "DRAFT"],
   CLOSED: ["ACTIVE", "DRAFT"],
};

/** DRAFT -> ACTIVE -> CLOSED, with a controlled reopen path. */
export function isValidStatusTransition(
   from: PlatformFeedbackStatusValue,
   to: PlatformFeedbackStatusValue
): boolean {
   return ALLOWED_TRANSITIONS[from].includes(to);
}

export function formatResponseCount(count: number): string {
   return count === 1 ? "1 response" : `${count} responses`;
}

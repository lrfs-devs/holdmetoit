import type {
   PlatformFeedbackQuestionDraft,
   PlatformFeedbackQuestionType,
   PlatformFeedbackStatusValue,
} from "./platform-feedback.types";

export interface SubmissionQuestion {
   id: string;
   prompt: string;
   isRequired: boolean;
   type: PlatformFeedbackQuestionType;
   options: { id: string }[];
}

export interface SubmissionValidationResult {
   valid: boolean;
   errors: Record<string, string>;
}

/**
 * Trims prompts and option labels, drops empty options, and assigns the
 * persisted display order. Pure domain helper (Law L7).
 */
export function normalizeQuestions(questions: PlatformFeedbackQuestionDraft[]) {
   return questions
      .map((question) => {
         const prompt = question.prompt.trim();
         const options =
            question.type === "CHOICE"
               ? question.options
                    .map((option) => option.label.trim())
                    .filter((label) => label.length > 0)
                    .map((label, index) => ({ label, sortOrder: index }))
               : [];

         return {
            prompt,
            isRequired: question.isRequired,
            type: question.type,
            options,
         };
      })
      .filter((question) => question.prompt.length > 0)
      .map((question, index) => ({ ...question, sortOrder: index }));
}

/**
 * Validates that every required question has a valid answer.
 * Text answers must be non-empty when required; poll answers must be one of
 * the question's option ids. Optional blanks are allowed.
 */
export function validateSubmission(
   questions: SubmissionQuestion[],
   answers: Record<string, string>
): SubmissionValidationResult {
   const errors: Record<string, string> = {};

   for (const question of questions) {
      const answer = (answers[question.id] ?? "").trim();

      if (question.type === "CHOICE") {
         if (!answer) {
            if (question.isRequired) {
               errors[question.id] = "Choose an option.";
            }
            continue;
         }

         if (!question.options.some((option) => option.id === answer)) {
            errors[question.id] = "Choose a valid option.";
         }
         continue;
      }

      if (question.isRequired && !answer) {
         errors[question.id] = "This question is required.";
      }
   }

   return { valid: Object.keys(errors).length === 0, errors };
}

/**
 * Percentage of answered responses, rounded to one decimal.
 * A zero denominator produces zero, never NaN or Infinity.
 */
export function calculatePollPercentage(count: number, total: number): number {
   if (!Number.isFinite(count) || !Number.isFinite(total) || total <= 0) {
      return 0;
   }

   const boundedCount = Math.min(Math.max(count, 0), total);
   return Math.round((boundedCount / total) * 1000) / 10;
}

export function formatPollPercentage(percentage: number): string {
   const rounded = Math.round(percentage * 10) / 10;
   return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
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

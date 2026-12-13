import type {
   PlatformFeedbackQuestionDraft,
   PlatformFeedbackQuestionType,
   PlatformFeedbackStatusValue,
} from "./platform-feedback.types";

export interface SubmissionQuestion {
   id: string;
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

export const RATING_SCORES = [1, 2, 3, 4, 5] as const;

const VALID_RATING_VALUES = new Set(["1", "2", "3", "4", "5"]);

/**
 * Validates that every required question has a valid answer.
 * Text answers must be non-empty when required; poll answers must be one of
 * the question's option ids; rating answers must be an integer 1..5.
 * Optional blanks are allowed.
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

      if (question.type === "RATING") {
         if (!answer) {
            if (question.isRequired) {
               errors[question.id] = "Select a rating.";
            }
            continue;
         }

         if (!VALID_RATING_VALUES.has(answer)) {
            errors[question.id] = "Select a rating between 1 and 5.";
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
 * Computes the average rating rounded to one decimal place from per-score
 * counts (scores 1..5). Returns 0 when no ratings have been recorded.
 */
export function calculateAverageRating(
   countsByScore: Record<number, number>
): number {
   let weightedSum = 0;
   let totalCount = 0;

   for (const score of RATING_SCORES) {
      const count = countsByScore[score] ?? 0;
      if (Number.isFinite(count) && count > 0) {
         weightedSum += score * count;
         totalCount += count;
      }
   }

   if (totalCount <= 0) {
      return 0;
   }

   return Math.round((weightedSum / totalCount) * 10) / 10;
}

export function buildRatingDistribution(
   countsByScore: Record<number, number>,
   answeredCount: number
) {
   return RATING_SCORES.map((score) => {
      const count = countsByScore[score] ?? 0;
      return {
         score,
         count,
         percentage: calculatePollPercentage(count, answeredCount),
      };
   });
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

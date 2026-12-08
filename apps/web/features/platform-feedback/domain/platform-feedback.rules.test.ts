import { describe, expect, it } from "vitest";

import {
   buildRatingDistribution,
   calculateAverageRating,
   calculatePollPercentage,
   formatPollPercentage,
   formatResponseCount,
   isValidStatusTransition,
   normalizeQuestions,
   validateSubmission,
} from "./platform-feedback.rules";

describe("normalizeQuestions", () => {
   it("trims text prompts, drops blanks, and never keeps text options", () => {
      const result = normalizeQuestions([
         {
            prompt: "  How are you?  ",
            isRequired: true,
            type: "TEXT",
            options: [],
         },
         {
            prompt: "   ",
            isRequired: false,
            type: "TEXT",
            options: [],
         },
      ]);

      expect(result).toEqual([
         {
            prompt: "How are you?",
            isRequired: true,
            type: "TEXT",
            options: [],
            sortOrder: 0,
         },
      ]);
   });

   it("trims and orders poll options, dropping empty labels", () => {
      const result = normalizeQuestions([
         {
            prompt: "Pick one",
            isRequired: true,
            type: "CHOICE",
            options: [{ label: "  Yes  " }, { label: "   " }, { label: "No" }],
         },
      ]);

      expect(result).toEqual([
         {
            prompt: "Pick one",
            isRequired: true,
            type: "CHOICE",
            options: [
               { label: "Yes", sortOrder: 0 },
               { label: "No", sortOrder: 1 },
            ],
            sortOrder: 0,
         },
      ]);
   });
});

describe("validateSubmission", () => {
   const textQuestion = {
      id: "q1",
      prompt: "Required text",
      isRequired: true,
      type: "TEXT" as const,
      options: [],
   };
   const optionalText = {
      id: "q2",
      prompt: "Optional text",
      isRequired: false,
      type: "TEXT" as const,
      options: [],
   };
   const pollQuestion = {
      id: "q3",
      prompt: "Pick one",
      isRequired: true,
      type: "CHOICE" as const,
      options: [{ id: "o1" }, { id: "o2" }],
   };
   const optionalPoll = {
      id: "q4",
      prompt: "Optional poll",
      isRequired: false,
      type: "CHOICE" as const,
      options: [{ id: "o3" }],
   };

   it("keeps text validation behavior", () => {
      expect(
         validateSubmission([textQuestion, optionalText], {
            q2: "fine",
         })
      ).toEqual({
         valid: false,
         errors: { q1: "This question is required." },
      });
      expect(
         validateSubmission([textQuestion, optionalText], {
            q1: "answer",
            q2: "",
         }).valid
      ).toBe(true);
   });

   it("requires a choice and accepts a valid option id", () => {
      expect(validateSubmission([pollQuestion], {}).errors.q3).toBe(
         "Choose an option."
      );
      expect(validateSubmission([pollQuestion], { q3: "o2" }).valid).toBe(true);
   });

   it("rejects an option id that does not belong to the question", () => {
      expect(
         validateSubmission([pollQuestion], { q3: "not-an-option" }).errors.q3
      ).toBe("Choose a valid option.");
   });

   it("allows an optional poll to stay blank", () => {
      expect(validateSubmission([optionalPoll], {}).valid).toBe(true);
   });

   const ratingQuestion = {
      id: "q5",
      isRequired: true,
      type: "RATING" as const,
      options: [],
   };

   it("validates 1-5 rating questions", () => {
      expect(validateSubmission([ratingQuestion], {}).errors.q5).toBe(
         "Select a rating."
      );
      expect(validateSubmission([ratingQuestion], { q5: "6" }).errors.q5).toBe(
         "Select a rating between 1 and 5."
      );
      expect(validateSubmission([ratingQuestion], { q5: "5" }).valid).toBe(
         true
      );
      expect(
         validateSubmission([{ ...ratingQuestion, isRequired: false }], {})
            .valid
      ).toBe(true);
   });
});

describe("rating calculations", () => {
   it("computes average rating rounded to one decimal and 0 when empty", () => {
      expect(calculateAverageRating({})).toBe(0);
      expect(calculateAverageRating({ 5: 2, 4: 1 })).toBe(4.7);
      expect(buildRatingDistribution({ 5: 2, 4: 1 }, 3)).toHaveLength(5);
   });
});

describe("poll percentages", () => {
   it("returns zero for an empty denominator", () => {
      expect(calculatePollPercentage(0, 0)).toBe(0);
      expect(calculatePollPercentage(3, 0)).toBe(0);
   });

   it("rounds to one decimal and clamps invalid counts", () => {
      expect(calculatePollPercentage(1, 3)).toBe(33.3);
      expect(calculatePollPercentage(2, 3)).toBe(66.7);
      expect(calculatePollPercentage(99, 3)).toBe(100);
      expect(calculatePollPercentage(-1, 3)).toBe(0);
   });

   it("formats whole and fractional percentages", () => {
      expect(formatPollPercentage(50)).toBe("50%");
      expect(formatPollPercentage(33.3)).toBe("33.3%");
   });
});

describe("isValidStatusTransition", () => {
   it("allows the documented lifecycle transitions", () => {
      expect(isValidStatusTransition("DRAFT", "ACTIVE")).toBe(true);
      expect(isValidStatusTransition("ACTIVE", "CLOSED")).toBe(true);
      expect(isValidStatusTransition("CLOSED", "ACTIVE")).toBe(true);
      expect(isValidStatusTransition("CLOSED", "DRAFT")).toBe(true);
   });

   it("rejects reopening a draft or skipping states", () => {
      expect(isValidStatusTransition("DRAFT", "CLOSED")).toBe(false);
      expect(isValidStatusTransition("ACTIVE", "ACTIVE")).toBe(false);
      expect(isValidStatusTransition("DRAFT", "DRAFT")).toBe(false);
   });
});

describe("formatResponseCount", () => {
   it("uses the singular form for one response", () => {
      expect(formatResponseCount(1)).toBe("1 response");
      expect(formatResponseCount(0)).toBe("0 responses");
   });
});

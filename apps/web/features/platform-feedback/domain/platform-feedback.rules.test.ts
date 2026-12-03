import { describe, expect, it } from "vitest";

import {
   canEditStructure,
   formatResponseCount,
   isValidStatusTransition,
   normalizeQuestions,
   validateSubmission,
} from "./platform-feedback.rules";

describe("normalizeQuestions", () => {
   it("trims prompts, drops blanks, and assigns sort order", () => {
      const result = normalizeQuestions([
         { prompt: "  How are you?  ", isRequired: true },
         { prompt: "   ", isRequired: false },
         { prompt: "Anything else?", isRequired: false },
      ]);

      expect(result).toEqual([
         { prompt: "How are you?", isRequired: true, sortOrder: 0 },
         { prompt: "Anything else?", isRequired: false, sortOrder: 1 },
      ]);
   });
});

describe("validateSubmission", () => {
   const questions = [
      { id: "q1", prompt: "Required", isRequired: true },
      { id: "q2", prompt: "Optional", isRequired: false },
   ];

   it("rejects missing required answers", () => {
      const result = validateSubmission(questions, { q2: "fine" });

      expect(result.valid).toBe(false);
      expect(result.errors.q1).toBe("This question is required.");
      expect(result.errors.q2).toBeUndefined();
   });

   it("rejects whitespace-only required answers", () => {
      const result = validateSubmission(questions, { q1: "   " });

      expect(result.valid).toBe(false);
   });

   it("accepts a filled required answer and a blank optional answer", () => {
      const result = validateSubmission(questions, { q1: "answer", q2: "" });

      expect(result.valid).toBe(true);
      expect(result.errors).toEqual({});
   });
});

describe("canEditStructure", () => {
   it("locks question edits after the first response", () => {
      expect(canEditStructure(false)).toBe(true);
      expect(canEditStructure(true)).toBe(false);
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

// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";

import {
   clearPlatformFeedbackDraft,
   MAX_DRAFT_AGE_MS,
   platformFeedbackDraftKey,
   PLATFORM_FEEDBACK_DRAFT_VERSION,
   readPlatformFeedbackDraft,
   writePlatformFeedbackDraft,
} from "./platform-feedback-draft";

const FORM_ID = "clx1234567890abcdefghij";
const QUESTION_IDS = ["q1", "q2"];

describe("platform feedback draft storage", () => {
   beforeEach(() => {
      window.localStorage.clear();
   });

   it("scopes the key by user and form", () => {
      expect(platformFeedbackDraftKey("user-1", FORM_ID)).toBe(
         `hmt_pf_draft_user-1_${FORM_ID}`
      );
      expect(platformFeedbackDraftKey("user-2", FORM_ID)).not.toBe(
         platformFeedbackDraftKey("user-1", FORM_ID)
      );
   });

   it("round-trips answers for the same user and question set", () => {
      writePlatformFeedbackDraft(FORM_ID, "user-1", QUESTION_IDS, {
         q1: "hello",
         q2: "world",
      });

      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-1", QUESTION_IDS)
      ).toEqual({ q1: "hello", q2: "world" });
   });

   it("never restores another user's draft", () => {
      writePlatformFeedbackDraft(FORM_ID, "user-1", QUESTION_IDS, {
         q1: "private answer",
      });

      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-2", QUESTION_IDS)
      ).toBeNull();
   });

   it("discards drafts written for a different question structure", () => {
      writePlatformFeedbackDraft(FORM_ID, "user-1", QUESTION_IDS, {
         q1: "hello",
      });

      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-1", ["q1", "q3"])
      ).toBeNull();
      expect(
         window.localStorage.getItem(
            platformFeedbackDraftKey("user-1", FORM_ID)
         )
      ).toBeNull();
   });

   it("discards drafts older than 30 days", () => {
      writePlatformFeedbackDraft(FORM_ID, "user-1", QUESTION_IDS, {
         q1: "stale",
      });

      const future = Date.now() + MAX_DRAFT_AGE_MS + 1;
      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-1", QUESTION_IDS, future)
      ).toBeNull();
   });

   it("ignores unknown versions and corrupt JSON", () => {
      window.localStorage.setItem(
         platformFeedbackDraftKey("user-1", FORM_ID),
         JSON.stringify({
            v: 1,
            userId: "user-1",
            formId: FORM_ID,
            questionIds: QUESTION_IDS,
            answers: { q1: "old" },
            savedAt: Date.now(),
         })
      );
      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-1", QUESTION_IDS)
      ).toBeNull();

      window.localStorage.setItem(
         platformFeedbackDraftKey("user-1", FORM_ID),
         "{not-json"
      );
      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-1", QUESTION_IDS)
      ).toBeNull();
   });

   it("drops non-string answer values", () => {
      window.localStorage.setItem(
         platformFeedbackDraftKey("user-1", FORM_ID),
         JSON.stringify({
            v: PLATFORM_FEEDBACK_DRAFT_VERSION,
            userId: "user-1",
            formId: FORM_ID,
            questionIds: QUESTION_IDS,
            answers: { q1: "ok", q2: 42 },
            savedAt: Date.now(),
         })
      );

      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-1", QUESTION_IDS)
      ).toEqual({ q1: "ok" });
   });

   it("clears only the matching user + form entry", () => {
      writePlatformFeedbackDraft(FORM_ID, "user-1", QUESTION_IDS, {
         q1: "one",
      });
      writePlatformFeedbackDraft(FORM_ID, "user-2", QUESTION_IDS, {
         q1: "two",
      });

      clearPlatformFeedbackDraft(FORM_ID, "user-1");

      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-1", QUESTION_IDS)
      ).toBeNull();
      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-2", QUESTION_IDS)
      ).toEqual({ q1: "two" });
   });
});

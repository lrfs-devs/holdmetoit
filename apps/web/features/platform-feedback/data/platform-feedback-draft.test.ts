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
const SIGNATURE = "q1:TEXT:|q2:CHOICE:o1,o2";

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

   it("round-trips answers for the same user and structure", () => {
      writePlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE, {
         q1: "hello",
         q2: "o2",
      });

      expect(readPlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE)).toEqual({
         q1: "hello",
         q2: "o2",
      });
   });

   it("never restores another user's draft", () => {
      writePlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE, {
         q1: "private answer",
      });

      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-2", SIGNATURE)
      ).toBeNull();
   });

   it("discards drafts written for a different question or option structure", () => {
      writePlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE, {
         q1: "hello",
      });

      expect(
         readPlatformFeedbackDraft(
            FORM_ID,
            "user-1",
            "q1:TEXT:|q2:CHOICE:o1,o3"
         )
      ).toBeNull();
      expect(
         window.localStorage.getItem(
            platformFeedbackDraftKey("user-1", FORM_ID)
         )
      ).toBeNull();
   });

   it("drops answers that are not part of the current signature", () => {
      writePlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE, {
         q1: "hello",
         q9: "not part of this form",
      });

      expect(readPlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE)).toEqual({
         q1: "hello",
      });
   });

   it("discards drafts older than 30 days", () => {
      writePlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE, {
         q1: "stale",
      });

      const future = Date.now() + MAX_DRAFT_AGE_MS + 1;
      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE, future)
      ).toBeNull();
   });

   it("ignores unknown versions and corrupt JSON", () => {
      window.localStorage.setItem(
         platformFeedbackDraftKey("user-1", FORM_ID),
         JSON.stringify({
            v: 2,
            userId: "user-1",
            formId: FORM_ID,
            questionIds: ["q1"],
            answers: { q1: "old" },
            savedAt: Date.now(),
         })
      );
      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE)
      ).toBeNull();

      window.localStorage.setItem(
         platformFeedbackDraftKey("user-1", FORM_ID),
         "{not-json"
      );
      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE)
      ).toBeNull();
   });

   it("drops non-string answer values", () => {
      window.localStorage.setItem(
         platformFeedbackDraftKey("user-1", FORM_ID),
         JSON.stringify({
            v: PLATFORM_FEEDBACK_DRAFT_VERSION,
            userId: "user-1",
            formId: FORM_ID,
            signature: SIGNATURE,
            answers: { q1: "ok", q2: 42 },
            savedAt: Date.now(),
         })
      );

      expect(readPlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE)).toEqual({
         q1: "ok",
      });
   });

   it("clears only the matching user + form entry", () => {
      writePlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE, {
         q1: "one",
      });
      writePlatformFeedbackDraft(FORM_ID, "user-2", SIGNATURE, {
         q1: "two",
      });

      clearPlatformFeedbackDraft(FORM_ID, "user-1");

      expect(
         readPlatformFeedbackDraft(FORM_ID, "user-1", SIGNATURE)
      ).toBeNull();
      expect(readPlatformFeedbackDraft(FORM_ID, "user-2", SIGNATURE)).toEqual({
         q1: "two",
      });
   });
});

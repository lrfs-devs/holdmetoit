import { describe, expect, it } from "vitest";

import {
   extractDismissedChallengeTargets,
   extractDismissedFeedbackFormIds,
   MAX_SESSION_DISMISSALS,
   PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX,
   platformFeedbackDismissCookieName,
   selectDismissedCookiesToEvict,
} from "./platform-feedback-cookies";

const FORM_A = "clx1234567890abcdefghij";
const FORM_B = "clx0987654321zyxwvutsrq";
const FORM_C = "clx5555555555abcdefghij";

function dismissalCookie(formId: string, timestamp: number) {
   return {
      name: platformFeedbackDismissCookieName(formId),
      value: String(timestamp),
   };
}

describe("platform feedback dismissal cookies", () => {
   it("builds a namespaced cookie name", () => {
      expect(platformFeedbackDismissCookieName(FORM_A)).toBe(
         `${PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX}${FORM_A}`
      );
   });

   it("extracts only valid dismissed form ids", () => {
      const result = extractDismissedFeedbackFormIds([
         dismissalCookie(FORM_A, 100),
         { name: "holdmetoit_preview_as_participant", value: "1" },
         { name: "next-auth.session-token", value: "abc" },
         {
            name: `${PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX}../../etc`,
            value: "2",
         },
         { name: `${PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX}`, value: "3" },
         {
            name: `${PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX}short`,
            value: "4",
         },
         dismissalCookie(FORM_B, 200),
      ]);

      expect(result).toEqual([FORM_B, FORM_A]);
   });

   it("orders newest first and caps the result", () => {
      const cookies = Array.from(
         { length: MAX_SESSION_DISMISSALS + 3 },
         (_, i) =>
            dismissalCookie(
               `${FORM_A.slice(0, -2)}${String(i).padStart(2, "0")}`,
               i
            )
      );

      const result = extractDismissedFeedbackFormIds(cookies);

      expect(result).toHaveLength(MAX_SESSION_DISMISSALS);
      expect(result[0]).toBe(
         `${FORM_A.slice(0, -2)}${String(cookies.length - 1).padStart(2, "0")}`
      );
   });

   it("keeps legacy non-numeric values but sorts them last", () => {
      const result = extractDismissedFeedbackFormIds([
         dismissalCookie(FORM_A, 100),
         { name: platformFeedbackDismissCookieName(FORM_B), value: "legacy" },
      ]);

      expect(result).toEqual([FORM_A, FORM_B]);
   });

   it("evicts the oldest other cookie when a new form arrives at the cap", () => {
      const cookies = Array.from({ length: MAX_SESSION_DISMISSALS }, (_, i) =>
         dismissalCookie(
            `${FORM_A.slice(0, -2)}${String(i).padStart(2, "0")}`,
            i + 1
         )
      );

      const evicted = selectDismissedCookiesToEvict(
         cookies,
         platformFeedbackDismissCookieName(FORM_C)
      );

      expect(evicted).toEqual([cookies[0].name]);
   });

   it("does not evict when re-dismissing a form already at the cap", () => {
      const cookies = Array.from({ length: MAX_SESSION_DISMISSALS }, (_, i) =>
         dismissalCookie(
            `${FORM_A.slice(0, -2)}${String(i).padStart(2, "0")}`,
            i + 1
         )
      );
      const existingName = cookies[0].name;

      const evicted = selectDismissedCookiesToEvict(cookies, existingName);

      expect(evicted).toEqual([]);
   });

   it("does not evict while below the cap", () => {
      const evicted = selectDismissedCookiesToEvict(
         [dismissalCookie(FORM_A, 1)],
         platformFeedbackDismissCookieName(FORM_B)
      );

      expect(evicted).toEqual([]);
   });

   it("separates challenge-scoped dismissal cookies from platform form ids", () => {
      const challengeCookie = {
         name: platformFeedbackDismissCookieName(FORM_A, FORM_B),
         value: "500",
      };

      expect(extractDismissedFeedbackFormIds([challengeCookie])).toEqual([]);
      expect(extractDismissedChallengeTargets([challengeCookie])).toEqual([
         { formId: FORM_A, challengeId: FORM_B },
      ]);
   });
});

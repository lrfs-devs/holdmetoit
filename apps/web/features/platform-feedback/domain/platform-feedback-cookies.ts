export const PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX = "hmt_pf_dismissed_";
export const MAX_SESSION_DISMISSALS = 12;

/**
 * Prisma cuid/cuid2 or seeded feedback identifiers (alphanumeric + hyphens).
 * Keeps arbitrary cookie names from being interpreted as form or challenge ids.
 */
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{8,63}$/i;
const CHALLENGE_COOKIE_SEPARATOR = "__";

export interface PlatformFeedbackCookie {
   name: string;
   value: string;
}

export interface DismissedChallengeTarget {
   formId: string;
   challengeId: string;
}

export function platformFeedbackDismissCookieName(
   formId: string,
   challengeId?: string | null
): string {
   if (challengeId) {
      return `${PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX}${formId}${CHALLENGE_COOKIE_SEPARATOR}${challengeId}`;
   }
   return `${PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX}${formId}`;
}

/**
 * Returns the dismissed platform form ids from the request cookies, newest first and
 * capped at the session dismissal limit. Challenge-scoped cookies and malformed
 * cookies are ignored.
 */
export function extractDismissedFeedbackFormIds(
   cookies: PlatformFeedbackCookie[],
   limit = MAX_SESSION_DISMISSALS
): string[] {
   return cookies
      .filter((cookie) =>
         cookie.name.startsWith(PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX)
      )
      .map((cookie) => ({
         rawId: cookie.name.slice(
            PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX.length
         ),
         dismissedAt: Number(cookie.value) || 0,
      }))
      .filter(
         ({ rawId }) =>
            !rawId.includes(CHALLENGE_COOKIE_SEPARATOR) &&
            ID_PATTERN.test(rawId)
      )
      .sort((a, b) => b.dismissedAt - a.dismissedAt)
      .slice(0, limit)
      .map(({ rawId }) => rawId);
}

/**
 * Returns dismissed `(formId, challengeId)` pairs from request cookies, newest
 * first and capped at the session dismissal limit.
 */
export function extractDismissedChallengeTargets(
   cookies: PlatformFeedbackCookie[],
   limit = MAX_SESSION_DISMISSALS
): DismissedChallengeTarget[] {
   return cookies
      .filter((cookie) =>
         cookie.name.startsWith(PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX)
      )
      .map((cookie) => {
         const raw = cookie.name.slice(
            PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX.length
         );
         const sepIndex = raw.indexOf(CHALLENGE_COOKIE_SEPARATOR);
         if (sepIndex <= 0) {
            return null;
         }
         const formId = raw.slice(0, sepIndex);
         const challengeId = raw.slice(
            sepIndex + CHALLENGE_COOKIE_SEPARATOR.length
         );
         if (!ID_PATTERN.test(formId) || !ID_PATTERN.test(challengeId)) {
            return null;
         }
         return {
            formId,
            challengeId,
            dismissedAt: Number(cookie.value) || 0,
         };
      })
      .filter(
         (
            entry
         ): entry is {
            formId: string;
            challengeId: string;
            dismissedAt: number;
         } => entry !== null
      )
      .sort((a, b) => b.dismissedAt - a.dismissedAt)
      .slice(0, limit)
      .map(({ formId, challengeId }) => ({ formId, challengeId }));
}

/**
 * Chooses which existing dismissal cookies to evict before writing the incoming
 * one. A form that already has a cookie never causes another form's cookie to
 * be evicted.
 */
export function selectDismissedCookiesToEvict(
   cookies: PlatformFeedbackCookie[],
   incomingCookieName: string,
   limit = MAX_SESSION_DISMISSALS
): string[] {
   const dismissCookies = cookies.filter((cookie) =>
      cookie.name.startsWith(PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX)
   );
   const alreadyPresent = dismissCookies.some(
      (cookie) => cookie.name === incomingCookieName
   );
   const projectedCount = dismissCookies.length + (alreadyPresent ? 0 : 1);
   const overflow = Math.max(0, projectedCount - limit);

   if (overflow === 0) {
      return [];
   }

   return dismissCookies
      .filter((cookie) => cookie.name !== incomingCookieName)
      .sort((a, b) => (Number(a.value) || 0) - (Number(b.value) || 0))
      .slice(0, overflow)
      .map((cookie) => cookie.name);
}

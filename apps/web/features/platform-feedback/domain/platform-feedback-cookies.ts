export const PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX = "hmt_pf_dismissed_";
export const MAX_SESSION_DISMISSALS = 12;

/**
 * Prisma cuid/cuid2 identifiers are lowercase alphanumeric. The pattern keeps
 * arbitrary cookie names from being interpreted as form ids.
 */
const FORM_ID_PATTERN = /^[a-z0-9]{10,64}$/i;

export interface PlatformFeedbackCookie {
   name: string;
   value: string;
}

export function platformFeedbackDismissCookieName(formId: string): string {
   return `${PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX}${formId}`;
}

/**
 * Returns the dismissed form ids from the request cookies, newest first and
 * capped at the session dismissal limit. Unrelated or malformed cookies are
 * ignored.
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
         id: cookie.name.slice(PLATFORM_FEEDBACK_DISMISS_COOKIE_PREFIX.length),
         dismissedAt: Number(cookie.value) || 0,
      }))
      .filter(({ id }) => FORM_ID_PATTERN.test(id))
      .sort((a, b) => b.dismissedAt - a.dismissedAt)
      .slice(0, limit)
      .map(({ id }) => id);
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

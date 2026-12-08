import { NextResponse, type NextRequest } from "next/server";

import { publicEnv } from "@/core/env/client";
import { getServerEnv } from "@/core/env/server";
import {
   buildContentSecurityPolicy,
   CSP_NONCE_HEADER,
   generateCspNonce,
   getCspHeaderName,
} from "@/core/security/csp";

const SESSION_COOKIE_NAMES = [
   "authjs.session-token",
   "__Secure-authjs.session-token",
   "next-auth.session-token",
   "__Secure-next-auth.session-token",
];

const CRAWLER_USER_AGENTS =
   /Discordbot|Twitterbot|facebookexternalhit|LinkedInBot|Slackbot|TelegramBot|WhatsApp/i;

function isHttpsRequest(request: NextRequest): boolean {
   const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
   return forwardedProto === "https" || request.nextUrl.protocol === "https:";
}

/**
 * Network proxy enforcing per-request CSP nonces across application routes
 * and early auth gatekeeping on protected administrative and profile routes.
 *
 * Fine-grained RBAC (checking ADMIN vs DEV vs PARTICIPANT roles) remains enforced by
 * Server Component layouts and Server Actions using the database-backed session.
 */
export function proxy(request: NextRequest) {
   const env = getServerEnv();
   const { pathname } = request.nextUrl;

   const nonce = generateCspNonce();
   const cspHeaderName = getCspHeaderName(env.CSP_ENFORCE);
   const cspHeaderValue = buildContentSecurityPolicy({
      nonce,
      isDev: env.NODE_ENV === "development",
      includeUpgradeInsecureRequests: isHttpsRequest(request),
      supabaseUrl: env.SUPABASE_URL || publicEnv.NEXT_PUBLIC_SUPABASE_URL,
   });

   const requestHeaders = new Headers(request.headers);
   requestHeaders.set(CSP_NONCE_HEADER, nonce);
   requestHeaders.set(cspHeaderName, cspHeaderValue);

   const nextWithCsp = () => {
      const response = NextResponse.next({
         request: {
            headers: requestHeaders,
         },
      });
      response.headers.set(cspHeaderName, cspHeaderValue);
      return response;
   };

   const redirectHomeWithCsp = () => {
      const response = NextResponse.redirect(new URL("/", request.url));
      response.headers.set(cspHeaderName, cspHeaderValue);
      return response;
   };

   if (pathname.startsWith("/admin") || pathname.startsWith("/devboard")) {
      const isDevBypass =
         env.NODE_ENV === "development" &&
         (env.ALLOW_DEV_BYPASS || !env.AUTH_DISCORD_ID);

      if (isDevBypass) {
         return nextWithCsp();
      }

      const hasSessionCookie = SESSION_COOKIE_NAMES.some(
         (name) =>
            request.cookies.has(name) &&
            Boolean(request.cookies.get(name)?.value)
      );

      if (!hasSessionCookie) {
         return redirectHomeWithCsp();
      }
   }

   const isProfileRoute =
      pathname === "/profile" ||
      pathname.startsWith("/profile/") ||
      pathname.startsWith("/@") ||
      pathname.startsWith("/%40");

   if (isProfileRoute) {
      const userAgent = request.headers.get("user-agent") ?? "";
      const isCrawler = CRAWLER_USER_AGENTS.test(userAgent);

      // Social crawlers (e.g. Discordbot) bypass proxy redirection so they can scrape
      // OpenGraph / Twitter metadata tags for rich link embeds in chat.
      if (isCrawler) {
         return nextWithCsp();
      }

      const hasSessionCookie = SESSION_COOKIE_NAMES.some(
         (name) =>
            request.cookies.has(name) &&
            Boolean(request.cookies.get(name)?.value)
      );

      if (!hasSessionCookie) {
         return redirectHomeWithCsp();
      }
   }

   return nextWithCsp();
}

export const config = {
   matcher: [
      "/((?!api|_next/static|_next/image|favicon.ico|assets/|sounds/).*)",
   ],
};

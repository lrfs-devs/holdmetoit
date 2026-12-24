import { auth } from "@/core/auth";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";
import { promotionEntry, promotionYear } from "../data/edition.repository";
import type { ReadResult } from "../domain/replay";

// Only the disposable Playwright server can advance the edition calendar.
// Auth.js expiry and browser playback continue to use the real clock.
function editionNow() {
   if (
      process.env.NODE_ENV === "development" &&
      process.env.NEXT_DIST_DIR === ".next-e2e" &&
      process.env.E2E_WRAPPED_NOW &&
      process.env.DATABASE_URL &&
      process.env.DATABASE_URL === process.env.E2E_DATABASE_URL &&
      /e2e/i.test(new URL(process.env.DATABASE_URL).pathname)
   )
      return new Date(process.env.E2E_WRAPPED_NOW);
   return new Date();
}

// Request-local only. A failed flag lookup must never enable a story.
export async function withOwner<T>(
   read: (
      userId: string,
      now: Date,
      expires: string,
      discordId: string | null
   ) => Promise<ReadResult<T>>
): Promise<ReadResult<T>> {
   try {
      const session = await auth();
      const userId = session?.user?.id;
      if (!userId) return { kind: "unavailable" };
      if (
         !(await isFeatureEnabled(FEATURE_FLAG_KEYS.yearlyWrapped, {
            userId,
            userRole: session.user.role,
            isSpectator: false,
         }))
      )
         return { kind: "unavailable" };
      return await read(
         userId,
         editionNow(),
         session.expires,
         session.user.discordId
      );
   } catch {
      return { kind: "retry" };
   }
}

// Home is optional. Never block the cockpit on a missing edition or a storage failure.
export async function myWrappedPromotionYear() {
   const result = await withOwner(async (id, now) => ({
      kind: "ready",
      data: await promotionYear(id, now),
   }));
   return result.kind === "ready" ? result.data : null;
}

// Full Home entry including the locked countdown state. Flag-off, anonymous
// or failed reads resolve to null so the teaser stays hidden.
export async function myWrappedPromotionEntry() {
   const result = await withOwner(async (id, now) => ({
      kind: "ready" as const,
      data: await promotionEntry(id, now),
   }));
   return result.kind === "ready" ? result.data : null;
}

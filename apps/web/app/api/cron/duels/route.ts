import { timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getServerEnv } from "@/core/env/server";
import { createLogger, logEvents } from "@/core/observability/logger";
import { cacheTags, invalidateTags } from "@/core/cache";
import { runDuelMaintenance } from "@/features/duels/data/duel-maintenance";

export const dynamic = "force-dynamic";

const logger = createLogger("duels.cron");

function isAuthorized(request: Request, secret: string): boolean {
   const expected = Buffer.from(`Bearer ${secret}`);
   const actual = Buffer.from(request.headers.get("authorization") ?? "");
   return (
      actual.length === expected.length && timingSafeEqual(actual, expected)
   );
}

/** Scheduled duel upkeep, protected by `CRON_SECRET` like the other crons. */
export async function GET(request: Request) {
   const secret = getServerEnv().CRON_SECRET;
   if (!secret) {
      return NextResponse.json(
         { error: "Cron is not configured." },
         { status: 503 }
      );
   }
   if (!isAuthorized(request, secret)) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
   }

   try {
      const result = await runDuelMaintenance();
      for (const id of result.refreshChallengeIds) {
         invalidateTags([
            cacheTags.challengeScoreboard(id),
            cacheTags.challengeMetadata(id),
         ]);
         revalidatePath(`/challenge/${id}`);
      }
      return NextResponse.json(
         { ok: result.failed === 0, ...result },
         { status: result.failed === 0 ? 200 : 500 }
      );
   } catch (error) {
      logger.error(logEvents.appError, { error });
      return NextResponse.json(
         { error: "Duel maintenance failed." },
         { status: 500 }
      );
   }
}

import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getServerEnv } from "@/core/env/server";
import { createLogger, logEvents } from "@/core/observability/logger";
import { sweepOrphanedFeedbackAttachments } from "@/features/feedback/data/feedback-attachment.storage";

export const dynamic = "force-dynamic";

const logger = createLogger("feedback.attachments.sweep");

function isAuthorized(request: Request, secret: string): boolean {
   const header = request.headers.get("authorization") ?? "";
   const expected = Buffer.from(`Bearer ${secret}`);
   const actual = Buffer.from(header);
   return (
      actual.length === expected.length && timingSafeEqual(actual, expected)
   );
}

/**
 * Scheduled maintenance: removes unreferenced feedback uploads older than the
 * orphan age threshold. Protected by `CRON_SECRET` (Vercel Cron sends it as a
 * bearer token) and refuses to run when the secret is not configured.
 */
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
      const result = await sweepOrphanedFeedbackAttachments();
      logger.info(logEvents.feedbackAttachmentOrphansSwept, {
         context: { ...result },
      });

      if (!result.cursorSaved) {
         // Without the saved offset the next run rescans the same window.
         logger.warn(logEvents.feedbackAttachmentSweepCursorFailed, {
            context: { ...result },
         });
         return NextResponse.json(
            {
               ok: false,
               error: "Sweep finished but its progress cursor could not be saved.",
               ...result,
            },
            { status: 500 }
         );
      }

      return NextResponse.json({ ok: true, ...result });
   } catch (error) {
      logger.error(logEvents.storageCleanupSkipped, { error });
      return NextResponse.json({ error: "Cleanup failed." }, { status: 500 });
   }
}

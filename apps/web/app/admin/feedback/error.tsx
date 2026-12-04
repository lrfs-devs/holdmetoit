"use client";

import { useEffect } from "react";
import Link from "next/link";

import { ErrorState } from "@/components/state/error-state";
import { Button } from "@/components/ui/button";
import { logError, logEvents } from "@/core/observability/logger";

interface AdminPlatformFeedbackErrorProps {
   error: Error & { digest?: string };
   reset: () => void;
}

export default function AdminPlatformFeedbackError({
   error,
   reset,
}: AdminPlatformFeedbackErrorProps) {
   useEffect(() => {
      logError(logEvents.appError, {
         scope: "admin.platform_feedback.boundary",
         tags: { boundary: "admin-platform-feedback-error" },
         context: { digest: error.digest ?? "" },
         error,
      });
   }, [error]);

   return (
      <div className="mx-auto flex min-h-[50vh] max-w-lg flex-col items-center justify-center gap-4 px-4 py-12">
         <ErrorState
            title="Platform Feedback Error"
            message="An unexpected error occurred while loading platform feedback. You can retry or return to the admin console."
         />
         <div className="flex flex-wrap items-center justify-center gap-3">
            <Button
               type="button"
               variant="default"
               className="min-h-control-sm"
               onClick={reset}
            >
               Try again
            </Button>
            <Button asChild variant="secondary" className="min-h-control-sm">
               <Link href="/admin">Back to Console</Link>
            </Button>
         </div>
      </div>
   );
}

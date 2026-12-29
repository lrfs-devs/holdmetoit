"use client";

import { Button } from "@/components/ui/button";

/** Error boundary for the announcements admin console (Law L9). */
export default function AdminAnnouncementsError({
   error,
   reset,
}: {
   error: Error & { digest?: string };
   reset: () => void;
}) {
   console.error("Announcements admin error:", error);

   return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-4 rounded-3xl border border-border-default bg-surface-primary p-8 text-center">
         <h2 className="text-lg font-bold text-white">
            Could not load announcements
         </h2>
         <p className="max-w-md text-xs text-text-tertiary">
            The announcement console failed to load. Retry, and if the problem
            persists check the ypt-bot and Tasker logs.
         </p>
         <Button type="button" onClick={reset}>
            Try again
         </Button>
      </div>
   );
}

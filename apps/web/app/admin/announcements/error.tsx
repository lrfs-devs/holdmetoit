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
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-4 rounded-2xl border border-border-default bg-surface-primary p-8 text-center">
         <h2 className="font-display text-lg font-semibold text-text-primary">
            Could not load announcements
         </h2>
         <p className="max-w-md text-sm leading-relaxed text-text-muted">
            The announcement page failed to load. Try again. If it keeps
            happening, check the Discord connection in Roles &amp; settings.
         </p>
         <Button type="button" onClick={reset} className="min-h-11 sm:min-h-10">
            Try again
         </Button>
      </div>
   );
}

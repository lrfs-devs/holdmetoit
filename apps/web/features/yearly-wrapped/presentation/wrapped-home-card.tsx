"use client";
import { stillOwner, useEntryOwner } from "./use-entry-owner";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { dismissMyWrappedPromotion } from "../api/edition.actions";
import { YearlyWrappedLauncher } from "./yearly-wrapped-launcher";
import { formatCountdown, remainingMs } from "../domain/release-countdown";

// Ticks down to the server-provided disclosure instant. At zero (or when a
// backgrounded tab resumes) it asks the server to revalidate eligibility; the
// server remains authoritative and swaps this card to Play only when open.
// Mounted only in the locked state so released cards never need a router.
function useReleaseCountdown(
   unlocksAt: string | null | undefined
): number | null {
   const router = useRouter();
   const [remaining, setRemaining] = useState<number | null>(null);

   useEffect(() => {
      if (!unlocksAt) return;
      let refreshed = false;
      const tick = () => {
         const ms = remainingMs(unlocksAt, Date.now());
         setRemaining(ms);
         if (ms <= 0 && !refreshed) {
            refreshed = true;
            router.refresh();
         }
      };
      tick();
      const id = setInterval(tick, 1000);
      const onResume = () => {
         if (document.visibilityState !== "hidden") tick();
      };
      window.addEventListener("focus", onResume);
      document.addEventListener("visibilitychange", onResume);
      return () => {
         clearInterval(id);
         window.removeEventListener("focus", onResume);
         document.removeEventListener("visibilitychange", onResume);
      };
   }, [unlocksAt, router]);

   return remaining;
}

function LockedCountdown({
   unlocksAt,
}: {
   unlocksAt: string | null | undefined;
}) {
   const remaining = useReleaseCountdown(unlocksAt);
   return (
      <div className="space-y-1">
         <p className="text-sm font-medium text-text-secondary">
            We’ve been keeping count 👀
         </p>
         <p
            role="timer"
            className="font-display text-xl font-bold text-text-primary"
         >
            {remaining === null
               ? "Unwrapping soon…"
               : remaining > 0
                 ? `Unwrapping in.... ${formatCountdown(remaining)}`
                 : "Unwrapping…"}
         </p>
      </div>
   );
}

export function WrappedHomeCard({
   owner,
   year,
   locked = false,
   unlocksAt = null,
}: {
   owner: string;
   year: number;
   locked?: boolean;
   unlocksAt?: string | null;
}) {
   const access = useEntryOwner(owner);
   const [state, setState] = useState<"visible" | "hidden" | "error">(
      "visible"
   );
   async function dismiss() {
      setState("hidden");
      try {
         if (!(await stillOwner(owner))) return;
         const result = await dismissMyWrappedPromotion(year, owner);
         if (result.kind !== "retry") return;
      } catch {
         /* Network interruptions are retryable. */
      }
      setState("error");
   }
   if (access.status === "revoked" || state === "hidden") return null;
   if (access.status === "retry")
      return (
         <p role="alert">
            Couldn’t check access.{" "}
            <button onClick={access.retry}>Try again</button>
         </p>
      );
   return (
      <aside
         aria-label="Yearly Wrapped"
         data-private="true"
         className="relative rounded-2xl border border-border-strong bg-surface-elevated p-5 sm:p-6"
      >
         <div className="flex flex-wrap items-center justify-between gap-4 pr-6">
            <div>
               {locked ? (
                  <LockedCountdown unlocksAt={unlocksAt} />
               ) : (
                  <>
                     <h2 className="font-display text-xl font-bold text-text-primary">
                        Your {year} in study
                     </h2>
                     <p className="mt-1 text-sm text-text-secondary">
                        Revisit your highlights anytime in Profile → Wrapped.
                     </p>
                  </>
               )}
            </div>
            {!locked && <YearlyWrappedLauncher owner={owner} year={year} />}
         </div>
         {!locked && (
            <button
               type="button"
               aria-label="Dismiss Yearly Wrapped"
               onClick={dismiss}
               className="absolute right-0 top-0 grid size-11 place-items-center rounded-full text-text-secondary hover:text-text-primary"
            >
               <X size={18} />
            </button>
         )}
         {!locked && state === "error" && (
            <p role="alert" className="mt-3 text-sm">
               Couldn’t dismiss this card.{" "}
               <button className="underline" onClick={dismiss}>
                  Try again
               </button>
            </p>
         )}
      </aside>
   );
}

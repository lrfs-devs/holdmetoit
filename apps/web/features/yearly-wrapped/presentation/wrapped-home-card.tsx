"use client";
import { stillOwner, useEntryOwner } from "./use-entry-owner";
import { useState } from "react";
import { X } from "lucide-react";
import { dismissMyWrappedPromotion } from "../api/edition.actions";
import { YearlyWrappedLauncher } from "./yearly-wrapped-launcher";

export function WrappedHomeCard({
   owner,
   year,
}: {
   owner: string;
   year: number;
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
               <h2 className="font-display text-xl font-bold text-text-primary">
                  Your {year} in study
               </h2>
               <p className="mt-1 text-sm text-text-secondary">
                  Revisit your highlights anytime in Profile → Wrapped.
               </p>
            </div>
            <YearlyWrappedLauncher allowClosing owner={owner} year={year} />
         </div>
         <button
            type="button"
            aria-label="Dismiss Yearly Wrapped"
            onClick={dismiss}
            className="absolute right-0 top-0 grid size-11 place-items-center rounded-full text-text-secondary hover:text-text-primary"
         >
            <X size={18} />
         </button>
         {state === "error" && (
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

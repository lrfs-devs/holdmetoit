"use client";
import Link from "next/link";
import type { ReadResult, YearEntry } from "../domain/replay";
import { stillOwner, useEntryOwner } from "./use-entry-owner";
import { useEffect, useState } from "react";
import { listMyWrappedYears } from "../api/edition.actions";
import { YearlyWrappedLauncher } from "./yearly-wrapped-launcher";

const date = new Intl.DateTimeFormat("en", {
   dateStyle: "long",
   timeZone: "UTC",
});
export function WrappedArchive({ owner }: { owner: string }) {
   const access = useEntryOwner(owner);
   if (access.status === "revoked") return null;
   if (access.status === "retry")
      return (
         <p role="alert">
            Couldn’t check access.{" "}
            <button onClick={access.retry}>Try again</button>
         </p>
      );
   return <ArchiveYears owner={owner} key={owner} />;
}
function ArchiveYears({ owner }: { owner: string }) {
   const [result, setResult] = useState<ReadResult<YearEntry[]>>();
   const [attempt, retry] = useState(0);
   useEffect(() => {
      let active = true;
      stillOwner(owner)
         .then((allowed) =>
            allowed
               ? listMyWrappedYears(owner)
               : ({ kind: "unavailable" } as const)
         )
         .then(
            (value) => {
               if (active) setResult(value);
            },
            () => {
               if (active) setResult({ kind: "retry" });
            }
         );
      return () => {
         active = false;
      };
   }, [attempt, owner]);
   return (
      <section
         aria-label="Wrapped archive"
         data-private="true"
         className="space-y-4"
      >
         <h2 className="font-display text-2xl font-bold">
            Your Yearly Wrapped
         </h2>
         {!result ? (
            <div
               role="status"
               className="animate-pulse rounded-2xl bg-surface-elevated p-6"
            >
               Loading your years…
            </div>
         ) : result.kind === "empty" ? (
            <p>
               Your first story will appear here after a year with study time
               logged.{" "}
               <Link className="underline" href="/">
                  Go to Home
               </Link>
            </p>
         ) : result.kind === "ready" ? (
            result.data.map((entry: YearEntry) => (
               <article
                  key={entry.year}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border-default bg-surface-elevated p-5"
               >
                  <div>
                     <h3 className="font-display text-xl font-bold">
                        {entry.year} Wrapped
                     </h3>
                     <p className="text-sm text-text-secondary">
                        Through {date.format(new Date(entry.through))} UTC
                     </p>
                  </div>
                  <YearlyWrappedLauncher
                     allowClosing
                     owner={owner}
                     year={entry.year}
                  />
               </article>
            ))
         ) : (
            <p role="alert">
               Your archive is unavailable.{" "}
               <button
                  className="underline"
                  onClick={() => {
                     setResult(undefined);
                     retry((n) => n + 1);
                  }}
               >
                  Try again
               </button>
            </p>
         )}
      </section>
   );
}

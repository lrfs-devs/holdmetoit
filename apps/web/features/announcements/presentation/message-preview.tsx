"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { splitDiscordMarkup } from "../domain/announcement-preview";
import type { AnnouncementPreview } from "../domain/announcement.types";

function MarkupText({
   text,
   labels,
}: {
   text: string;
   labels: Record<string, string>;
}) {
   const segments = splitDiscordMarkup(text, labels);
   return (
      <>
         {segments.map((segment, index) =>
            segment.type === "text" ? (
               <React.Fragment key={index}>{segment.text}</React.Fragment>
            ) : (
               <span
                  key={index}
                  className="rounded bg-surface-nested px-1 py-0.5 font-medium text-text-link"
               >
                  {segment.text}
               </span>
            )
         )}
      </>
   );
}

export function MessagePreview({
   preview,
   updating,
   error,
   channelLabel,
   mentionLabels,
   testHint,
   sending,
   onTest,
}: {
   preview: AnnouncementPreview | null;
   updating: boolean;
   error: string | null;
   channelLabel: string;
   mentionLabels: Record<string, string>;
   testHint: string;
   sending: boolean;
   onTest: () => void;
}) {
   const labels = {
      ...(preview?.mentionLabels ?? {}),
      ...mentionLabels,
   };

   return (
      <aside
         className="min-w-0 border-t border-border-default p-4 md:col-start-2 md:row-start-2 lg:col-start-3 lg:row-start-1 lg:border-l lg:border-t-0 xl:p-5"
         aria-label="Message preview"
         aria-busy={updating}
      >
         <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-text-primary">Preview</h2>
            <span className="sr-only" aria-live="polite">
               {updating ? "Updating preview" : ""}
            </span>
         </div>

         <div className="mt-3 overflow-hidden rounded-xl border border-border-default bg-surface-secondary">
            <div className="border-b border-border-default bg-surface-tertiary px-3.5 py-2 text-[13px] text-text-muted">
               #{" "}
               <span className="font-medium text-text-secondary">
                  {channelLabel}
               </span>
            </div>
            <div className="flex gap-3 p-3.5">
               <div
                  aria-hidden="true"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface-nested font-display text-base font-semibold text-text-brand"
               >
                  H
               </div>
               <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-1.5">
                     <span className="text-sm font-semibold text-text-primary">
                        HoldMeToIt
                     </span>
                     <span className="text-[11px] text-text-muted">Bot</span>
                     <span className="text-[11px] text-text-muted">
                        Today at 9:00 AM
                     </span>
                  </div>

                  {error ? (
                     <p className="mt-2 text-[13px] leading-relaxed text-feedback-error-text">
                        Preview unavailable. {error}
                     </p>
                  ) : preview ? (
                     preview.partCount > 1 ? (
                        <div className="mt-2 space-y-3">
                           {preview.parts.map((part, index) => (
                              <div key={index}>
                                 <p className="mb-1 text-[12px] text-text-muted">
                                    Message {index + 1} of {preview.partCount}
                                 </p>
                                 <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-text-secondary">
                                    <MarkupText text={part} labels={labels} />
                                 </div>
                              </div>
                           ))}
                        </div>
                     ) : (
                        <>
                           <div className="mt-1.5 whitespace-pre-wrap break-words text-[15px] font-semibold leading-snug text-text-primary">
                              <MarkupText
                                 text={preview.title}
                                 labels={labels}
                              />
                           </div>
                           <div className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-text-secondary">
                              <MarkupText
                                 text={preview.description}
                                 labels={labels}
                              />
                           </div>
                        </>
                     )
                  ) : (
                     <p className="mt-2 text-[13px] leading-relaxed text-text-muted">
                        Start typing a title and message to see the preview.
                     </p>
                  )}
               </div>
            </div>
         </div>

         {preview && preview.partCount > 1 ? (
            <p className="mt-2 text-[13px] leading-relaxed text-text-muted">
               This message will be sent as {preview.partCount} Discord
               messages.
            </p>
         ) : null}

         <Button
            type="button"
            variant="outline"
            onClick={onTest}
            disabled={sending}
            className="mt-3 min-h-11 w-full sm:min-h-10"
         >
            {sending ? "Sending…" : "Send test message"}
         </Button>
         <p className="mt-2 text-[13px] leading-relaxed text-text-muted">
            {testHint}
         </p>
      </aside>
   );
}

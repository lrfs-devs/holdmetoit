"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";

import { EmptyState } from "@/components/state/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
   Sheet,
   SheetContent,
   SheetDescription,
   SheetHeader,
   SheetTitle,
} from "@/components/ui/sheet";
import { UserAvatar } from "@/components/ui/user-avatar";
import { getPlatformFeedbackResponsesAction } from "@/features/platform-feedback/api/admin-platform-feedback.actions";
import type {
   AdminPlatformFeedbackSummary,
   PlatformFeedbackResponseRow,
} from "@/features/platform-feedback/domain/platform-feedback.types";

interface PlatformFeedbackResponsesSheetProps {
   form: AdminPlatformFeedbackSummary | null;
   isOpen: boolean;
   onClose: () => void;
}

function formatSubmittedAt(value: string): string {
   return new Date(value).toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
   });
}

export function PlatformFeedbackResponsesSheet({
   form,
   isOpen,
   onClose,
}: PlatformFeedbackResponsesSheetProps) {
   const [responses, setResponses] = useState<
      PlatformFeedbackResponseRow[] | null
   >(null);
   const [error, setError] = useState<string | null>(null);
   const [query, setQuery] = useState("");

   useEffect(() => {
      if (!isOpen || !form) {
         return;
      }

      let cancelled = false;
      setResponses(null);
      setError(null);
      setQuery("");

      void (async () => {
         const result = await getPlatformFeedbackResponsesAction({
            id: form.id,
         });

         if (cancelled) return;

         if (!result.ok) {
            setError(result.message);
            setResponses([]);
            return;
         }

         setResponses(result.data ?? []);
      })();

      return () => {
         cancelled = true;
      };
   }, [isOpen, form]);

   const visibleResponses = useMemo(() => {
      if (!responses) return [];
      const needle = query.trim().toLowerCase();
      if (!needle) return responses;

      return responses.filter((response) => {
         const identity = `${response.displayName ?? ""} ${
            response.username ?? ""
         }`.toLowerCase();

         return (
            identity.includes(needle) ||
            response.answers.some((answer) =>
               answer.value.toLowerCase().includes(needle)
            )
         );
      });
   }, [responses, query]);

   const hasResponses = Boolean(responses && responses.length > 0);

   return (
      <Sheet
         open={isOpen}
         onOpenChange={(open) => {
            if (!open) onClose();
         }}
      >
         <SheetContent
            side="right"
            className="flex w-full flex-col gap-0 overflow-hidden bg-surface-primary p-0 sm:max-w-panel-lg"
         >
            <SheetHeader className="border-b border-border-subtle px-6 pb-5 pr-12 pt-6">
               <SheetTitle className="font-display text-xl leading-tight">
                  {form?.title ?? "Responses"}
               </SheetTitle>
               <SheetDescription className="max-w-prose text-sm leading-relaxed">
                  {form
                     ? `${form.responseCount} submitted response${
                          form.responseCount === 1 ? "" : "s"
                       } · ${form.questions.length} question${
                          form.questions.length === 1 ? "" : "s"
                       }`
                     : "Review participant answers."}
               </SheetDescription>
            </SheetHeader>

            {hasResponses ? (
               <div className="flex items-center gap-3 border-b border-border-subtle px-6 py-3">
                  <div className="relative min-w-0 flex-1">
                     <Search
                        aria-hidden="true"
                        className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-tertiary"
                     />
                     <Input
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        aria-label="Search responses"
                        placeholder="Search by member or answer"
                        className="pl-8"
                     />
                  </div>
                  <span className="shrink-0 text-meta font-sans-tabular text-text-tertiary">
                     {visibleResponses.length} of {responses?.length ?? 0}
                  </span>
               </div>
            ) : null}

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
               {responses === null ? (
                  <div className="space-y-3">
                     <Skeleton className="h-32 w-full rounded-xl" />
                     <Skeleton className="h-32 w-full rounded-xl" />
                     <Skeleton className="h-32 w-full rounded-xl" />
                  </div>
               ) : error ? (
                  <div
                     role="alert"
                     className="rounded-xl border border-feedback-error/40 bg-feedback-error-bg/30 p-4 text-sm leading-relaxed text-feedback-error-text"
                  >
                     {error}
                  </div>
               ) : responses.length === 0 ? (
                  <EmptyState
                     title="No responses yet"
                     description="Publish the form and responses will appear here as participants answer."
                  />
               ) : visibleResponses.length === 0 ? (
                  <p className="py-8 text-center text-sm leading-relaxed text-text-tertiary">
                     No responses match “{query}”.
                  </p>
               ) : (
                  <ul className="divide-y divide-border-subtle">
                     {visibleResponses.map((response) => (
                        <li key={response.id} className="py-5">
                           <div className="flex items-center gap-3">
                              <UserAvatar
                                 src={response.image}
                                 name={
                                    response.displayName ??
                                    response.username ??
                                    "User"
                                 }
                                 userId={response.userId}
                                 size="sm"
                              />
                              <div className="min-w-0">
                                 <p className="truncate text-sm font-semibold text-white">
                                    {response.displayName ??
                                       response.username ??
                                       "Unknown member"}
                                 </p>
                                 <p className="truncate text-meta font-sans-tabular text-text-tertiary">
                                    {response.username
                                       ? `@${response.username}`
                                       : "No platform username"}{" "}
                                    · {formatSubmittedAt(response.submittedAt)}
                                 </p>
                              </div>
                           </div>

                           <dl className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2">
                              {response.answers.map((answer) => (
                                 <div
                                    key={answer.questionId}
                                    className="min-w-0"
                                 >
                                    <dt className="text-meta font-semibold uppercase tracking-wider text-text-tertiary">
                                       {answer.prompt}
                                    </dt>
                                    <dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-text-primary">
                                       {answer.value.trim() || "—"}
                                    </dd>
                                 </div>
                              ))}
                           </dl>
                        </li>
                     ))}
                  </ul>
               )}
            </div>
         </SheetContent>
      </Sheet>
   );
}

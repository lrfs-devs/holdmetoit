"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, Star } from "lucide-react";

import { EmptyState } from "@/components/state/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
   Select,
   SelectContent,
   SelectItem,
   SelectTrigger,
   SelectValue,
} from "@/components/ui/select";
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
import {
   formatPollPercentage,
   formatResponseCount,
} from "@/features/platform-feedback/domain/platform-feedback.rules";
import type {
   AdminPlatformFeedbackSummary,
   PlatformFeedbackChallengeFilterOption,
   PlatformFeedbackResults,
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
   const [results, setResults] = useState<PlatformFeedbackResults | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [query, setQuery] = useState("");
   const [selectedChallengeId, setSelectedChallengeId] = useState("ALL");
   const [availableChallenges, setAvailableChallenges] = useState<
      PlatformFeedbackChallengeFilterOption[]
   >([]);
   const [reloadKey, setReloadKey] = useState(0);

   useEffect(() => {
      setSelectedChallengeId("ALL");
      setAvailableChallenges([]);
   }, [form?.id]);

   useEffect(() => {
      if (!isOpen || !form) {
         return;
      }

      let cancelled = false;
      setResults(null);
      setError(null);
      setQuery("");

      const challengeId =
         selectedChallengeId !== "ALL" ? selectedChallengeId : undefined;

      void (async () => {
         try {
            const result = await getPlatformFeedbackResponsesAction({
               id: form.id,
               ...(challengeId ? { challengeId } : {}),
            });

            if (cancelled) return;

            if (!result.ok) {
               setError(result.message);
               setResults({
                  submittedCount: 0,
                  textResponses: [],
                  pollResults: [],
                  ratingResults: [],
               });
               return;
            }

            const data = result.data ?? {
               submittedCount: 0,
               textResponses: [],
               pollResults: [],
               ratingResults: [],
            };
            setResults(data);
            if (data.challenges && data.challenges.length > 0) {
               setAvailableChallenges(data.challenges);
            }
         } catch (requestError) {
            if (cancelled) return;
            setError(
               requestError instanceof Error
                  ? requestError.message
                  : "Failed to load feedback responses."
            );
            setResults({
               submittedCount: 0,
               textResponses: [],
               pollResults: [],
               ratingResults: [],
            });
         }
      })();

      return () => {
         cancelled = true;
      };
   }, [isOpen, form, reloadKey, selectedChallengeId]);

   const textResponses = useMemo(() => results?.textResponses ?? [], [results]);
   const pollResults = results?.pollResults ?? [];
   const ratingResults = results?.ratingResults ?? [];
   const submittedCount = results?.submittedCount ?? form?.responseCount ?? 0;

   const visibleResponses = useMemo(() => {
      const needle = query.trim().toLowerCase();
      if (!needle) return textResponses;

      return textResponses.filter((response) => {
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
   }, [textResponses, query]);

   const hasTextQuestions = Boolean(
      form?.questions.some((question) => question.type === "TEXT")
   );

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
                     ? `${formatResponseCount(submittedCount)} · ${
                          form.questions.length
                       } question${form.questions.length === 1 ? "" : "s"}`
                     : "Review participant answers."}
               </SheetDescription>
               {form?.kind === "CHALLENGE" && availableChallenges.length > 0 ? (
                  <div className="pt-3">
                     <Select
                        value={selectedChallengeId}
                        onValueChange={setSelectedChallengeId}
                     >
                        <SelectTrigger
                           aria-label="Filter by challenge"
                           className="h-9 w-full sm:w-64"
                        >
                           <SelectValue placeholder="All challenges" />
                        </SelectTrigger>
                        <SelectContent>
                           <SelectItem value="ALL">All challenges</SelectItem>
                           {availableChallenges.map((challenge) => (
                              <SelectItem
                                 key={challenge.id}
                                 value={challenge.id}
                              >
                                 {challenge.title}
                              </SelectItem>
                           ))}
                        </SelectContent>
                     </Select>
                  </div>
               ) : null}
            </SheetHeader>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
               {results === null ? (
                  <div className="space-y-3">
                     <Skeleton className="h-32 w-full rounded-xl" />
                     <Skeleton className="h-32 w-full rounded-xl" />
                     <Skeleton className="h-32 w-full rounded-xl" />
                  </div>
               ) : error ? (
                  <div
                     role="alert"
                     className="space-y-3 rounded-xl border border-feedback-error/40 bg-feedback-error-bg/30 p-4 text-sm leading-relaxed text-feedback-error-text"
                  >
                     <p>{error}</p>
                     <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-control-sm"
                        onClick={() => setReloadKey((value) => value + 1)}
                     >
                        Try again
                     </Button>
                  </div>
               ) : submittedCount === 0 ? (
                  <EmptyState
                     title="No responses yet"
                     description="Publish the form and responses will appear here as participants answer."
                  />
               ) : (
                  <div className="space-y-8">
                     {ratingResults.length > 0 ? (
                        <section
                           aria-labelledby="platform-feedback-ratings-heading"
                           className="space-y-4"
                        >
                           <div>
                              <h3
                                 id="platform-feedback-ratings-heading"
                                 className="text-sm font-semibold text-white"
                              >
                                 Ratings
                              </h3>
                              <p className="mt-1 text-meta leading-relaxed text-text-tertiary">
                                 Average 1–5 scores and score breakdown.
                              </p>
                           </div>
                           <ul className="space-y-5">
                              {ratingResults.map((result) => (
                                 <li key={result.questionId}>
                                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                                       <h4 className="text-sm font-medium leading-relaxed text-text-secondary">
                                          {result.prompt}
                                       </h4>
                                       <div className="flex items-center gap-3">
                                          {result.answeredCount > 0 ? (
                                             <span className="inline-flex items-center gap-1 text-sm font-semibold font-sans-tabular text-white">
                                                <Star
                                                   aria-hidden="true"
                                                   className="h-3.5 w-3.5 fill-amber-400 text-amber-400"
                                                />
                                                {result.averageRating.toFixed(
                                                   1
                                                )}
                                                <span className="text-text-tertiary">
                                                   / 5
                                                </span>
                                             </span>
                                          ) : null}
                                          <span className="text-meta font-sans-tabular text-text-tertiary">
                                             {result.answeredCount} of{" "}
                                             {result.submittedCount} answered
                                          </span>
                                       </div>
                                    </div>
                                    {result.answeredCount === 0 ? (
                                       <p className="mt-2 text-sm leading-relaxed text-text-tertiary">
                                          No ratings yet.
                                       </p>
                                    ) : (
                                       <ul className="mt-2 space-y-2">
                                          {[...result.distribution]
                                             .reverse()
                                             .map((bucket) => (
                                                <li
                                                   key={bucket.score}
                                                   className="flex items-center gap-3"
                                                >
                                                   <span className="w-8 shrink-0 text-meta font-sans-tabular text-text-secondary">
                                                      {bucket.score} ★
                                                   </span>
                                                   <div
                                                      aria-hidden="true"
                                                      className="h-1.5 flex-1 overflow-hidden rounded-pill bg-surface-elevated"
                                                   >
                                                      <span
                                                         className="block h-full rounded-pill bg-amber-400"
                                                         style={{
                                                            width: `${bucket.percentage}%`,
                                                         }}
                                                      />
                                                   </div>
                                                   <span className="w-16 shrink-0 text-right text-meta font-sans-tabular text-text-tertiary">
                                                      {formatPollPercentage(
                                                         bucket.percentage
                                                      )}
                                                   </span>
                                                </li>
                                             ))}
                                       </ul>
                                    )}
                                 </li>
                              ))}
                           </ul>
                        </section>
                     ) : null}

                     {pollResults.length > 0 ? (
                        <section
                           aria-labelledby="platform-feedback-polls-heading"
                           className={
                              ratingResults.length > 0
                                 ? "space-y-4 border-t border-border-subtle pt-6"
                                 : "space-y-4"
                           }
                        >
                           <div>
                              <h3
                                 id="platform-feedback-polls-heading"
                                 className="text-sm font-semibold text-white"
                              >
                                 Poll results
                              </h3>
                              <p className="mt-1 text-meta leading-relaxed text-text-tertiary">
                                 Percentages only. Individual choices stay
                                 private.
                              </p>
                           </div>
                           <ul className="space-y-5">
                              {pollResults.map((result) => (
                                 <li key={result.questionId}>
                                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                                       <h4 className="text-sm font-medium leading-relaxed text-text-secondary">
                                          {result.prompt}
                                       </h4>
                                       <span className="text-meta font-sans-tabular text-text-tertiary">
                                          {result.answeredCount} of{" "}
                                          {result.submittedCount} answered
                                       </span>
                                    </div>
                                    {result.answeredCount === 0 ? (
                                       <p className="mt-2 text-sm leading-relaxed text-text-tertiary">
                                          No poll answers yet.
                                       </p>
                                    ) : (
                                       <ul className="mt-2 space-y-2.5">
                                          {result.options.map((option) => (
                                             <li key={option.optionId}>
                                                <div className="flex items-baseline justify-between gap-3">
                                                   <span className="min-w-0 break-words text-sm leading-relaxed text-text-secondary">
                                                      {option.label}
                                                   </span>
                                                   <span className="shrink-0 text-meta font-sans-tabular text-text-secondary">
                                                      {formatPollPercentage(
                                                         option.percentage
                                                      )}
                                                   </span>
                                                </div>
                                                <div
                                                   aria-hidden="true"
                                                   className="mt-1 h-1.5 overflow-hidden rounded-pill bg-surface-elevated"
                                                >
                                                   <span
                                                      className="block h-full rounded-pill bg-text-tertiary"
                                                      style={{
                                                         width: `${option.percentage}%`,
                                                      }}
                                                   />
                                                </div>
                                             </li>
                                          ))}
                                       </ul>
                                    )}
                                 </li>
                              ))}
                           </ul>
                        </section>
                     ) : null}

                     {hasTextQuestions ? (
                        <section
                           aria-labelledby="platform-feedback-text-heading"
                           className={
                              pollResults.length > 0 || ratingResults.length > 0
                                 ? "space-y-3 border-t border-border-subtle pt-6"
                                 : "space-y-3"
                           }
                        >
                           <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                              <h3
                                 id="platform-feedback-text-heading"
                                 className="text-sm font-semibold text-white"
                              >
                                 Written answers
                              </h3>
                              {textResponses.length > 0 ? (
                                 <span className="text-meta font-sans-tabular text-text-tertiary">
                                    {visibleResponses.length} of{" "}
                                    {textResponses.length}
                                 </span>
                              ) : null}
                           </div>

                           {textResponses.length > 0 ? (
                              <>
                                 <div className="relative">
                                    <Search
                                       aria-hidden="true"
                                       className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-tertiary"
                                    />
                                    <Input
                                       type="search"
                                       value={query}
                                       onChange={(event) =>
                                          setQuery(event.target.value)
                                       }
                                       aria-label="Search written answers"
                                       placeholder="Search by member or answer"
                                       className="pl-8"
                                    />
                                 </div>

                                 {visibleResponses.length === 0 ? (
                                    <p className="py-8 text-center text-sm leading-relaxed text-text-tertiary">
                                       No responses match “{query}”.
                                    </p>
                                 ) : (
                                    <ul className="divide-y divide-border-subtle">
                                       {visibleResponses.map((response) => (
                                          <li
                                             key={response.id}
                                             className="py-5"
                                          >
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
                                                <div className="min-w-0 flex-1">
                                                   <div className="flex flex-wrap items-center gap-2">
                                                      <p className="truncate text-sm font-semibold text-white">
                                                         {response.displayName ??
                                                            response.username ??
                                                            "Unknown member"}
                                                      </p>
                                                      {response.challengeTitle ? (
                                                         <Badge variant="outline">
                                                            {
                                                               response.challengeTitle
                                                            }
                                                         </Badge>
                                                      ) : null}
                                                   </div>
                                                   <p className="truncate text-meta font-sans-tabular text-text-tertiary">
                                                      {response.username
                                                         ? `@${response.username}`
                                                         : "No platform username"}{" "}
                                                      ·{" "}
                                                      {formatSubmittedAt(
                                                         response.submittedAt
                                                      )}
                                                   </p>
                                                </div>
                                             </div>

                                             <dl className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2">
                                                {response.answers.map(
                                                   (answer) => (
                                                      <div
                                                         key={answer.questionId}
                                                         className="min-w-0"
                                                      >
                                                         <dt className="text-meta font-semibold uppercase tracking-wider text-text-tertiary">
                                                            {answer.prompt}
                                                         </dt>
                                                         <dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-text-primary">
                                                            {answer.value.trim() ||
                                                               "—"}
                                                         </dd>
                                                      </div>
                                                   )
                                                )}
                                             </dl>
                                          </li>
                                       ))}
                                    </ul>
                                 )}
                              </>
                           ) : (
                              <p className="text-sm leading-relaxed text-text-tertiary">
                                 No written answers yet.
                              </p>
                           )}
                        </section>
                     ) : null}
                  </div>
               )}
            </div>
         </SheetContent>
      </Sheet>
   );
}

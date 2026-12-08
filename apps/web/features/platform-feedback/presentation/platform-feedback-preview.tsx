"use client";

import { Star } from "lucide-react";

import type { PlatformFeedbackQuestionType } from "@/features/platform-feedback/domain/platform-feedback.types";

interface PlatformFeedbackPreviewProps {
   title: string;
   description: string;
   isStrict: boolean;
   questions: {
      key: string;
      prompt: string;
      isRequired: boolean;
      type: PlatformFeedbackQuestionType;
      options: { key: string; label: string }[];
   }[];
}

/**
 * Static preview of the participant popup. It mirrors the form being edited
 * so the host can see the shape of the request without leaving the editor.
 * The fake fields are decorative; only the preview copy is exposed to AT.
 */
export function PlatformFeedbackPreview({
   title,
   description,
   isStrict,
   questions,
}: PlatformFeedbackPreviewProps) {
   const visibleQuestions = questions.filter(
      (question) => question.prompt.trim().length > 0
   );

   return (
      <aside aria-label="Participant preview" className="space-y-4">
         <div className="flex items-center justify-between gap-2">
            <span className="text-meta uppercase tracking-wider text-text-tertiary">
               Participant preview
            </span>
            {isStrict ? (
               <span className="inline-flex items-center gap-1 rounded-full border border-border-default bg-surface-elevated px-2 py-0.5 text-meta font-semibold text-text-secondary">
                  Required
               </span>
            ) : null}
         </div>

         <div className="space-y-1.5">
            <h3 className="font-display text-lg font-semibold leading-snug text-white">
               {title.trim() || "Untitled feedback"}
            </h3>
            {description.trim() ? (
               <p className="text-sm leading-relaxed text-text-tertiary">
                  {description}
               </p>
            ) : null}
         </div>

         {visibleQuestions.length === 0 ? (
            <p className="text-sm leading-relaxed text-text-tertiary">
               Add a question to preview the participant view.
            </p>
         ) : (
            <ul className="space-y-3">
               {visibleQuestions.map((question, index) => {
                  const options = question.options.filter(
                     (option) => option.label.trim().length > 0
                  );

                  return (
                     <li key={question.key} className="space-y-1.5">
                        <p className="text-sm leading-relaxed text-text-secondary">
                           <span className="pr-1 text-text-tertiary">
                              {index + 1}.
                           </span>
                           {question.prompt}
                           {question.isRequired ? (
                              <span className="pl-1 text-feedback-error-text">
                                 *
                              </span>
                           ) : null}
                        </p>
                        {question.type === "CHOICE" ? (
                           options.length > 0 ? (
                              <ul aria-hidden="true" className="space-y-1.5">
                                 {options.map((option) => (
                                    <li
                                       key={option.key}
                                       className="flex items-center gap-2 rounded-control border border-input-field-border bg-input-field-bg px-3 py-2 text-sm text-text-secondary"
                                    >
                                       <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-input-field-border" />
                                       <span className="truncate">
                                          {option.label}
                                       </span>
                                    </li>
                                 ))}
                              </ul>
                           ) : (
                              <p
                                 aria-hidden="true"
                                 className="rounded-control border border-dashed border-border-default px-3 py-2 text-xs text-text-tertiary"
                              >
                                 Add options to preview choices.
                              </p>
                           )
                        ) : question.type === "RATING" ? (
                           <>
                              <span className="sr-only">Rating: 1 to 5</span>
                              <div
                                 aria-hidden="true"
                                 className="grid grid-cols-5 gap-1.5"
                              >
                                 {[1, 2, 3, 4, 5].map((score) => (
                                    <span
                                       key={score}
                                       className="flex h-9 items-center justify-center gap-1 rounded-control border border-input-field-border bg-input-field-bg text-xs font-semibold text-text-secondary"
                                    >
                                       <Star className="h-3 w-3 text-text-tertiary" />
                                       {score}
                                    </span>
                                 ))}
                              </div>
                           </>
                        ) : (
                           <div
                              aria-hidden="true"
                              className="h-10 rounded-control border border-input-field-border bg-input-field-bg"
                           />
                        )}
                     </li>
                  );
               })}
            </ul>
         )}

         <div className="flex justify-end border-t border-border-subtle pt-3">
            <span className="rounded-lg bg-action-primary px-3 py-1.5 text-xs font-semibold text-action-primary-text">
               Submit feedback
            </span>
         </div>
      </aside>
   );
}

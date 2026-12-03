"use client";

import {
   useCallback,
   useEffect,
   useMemo,
   useRef,
   useState,
   useTransition,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2, Lock } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
   Dialog,
   DialogContent,
   DialogDescription,
   DialogFooter,
   DialogHeader,
   DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
   dismissPlatformFeedbackAction,
   submitPlatformFeedbackResponseAction,
} from "@/features/platform-feedback/api/platform-feedback-response.actions";
import {
   clearPlatformFeedbackDraft,
   readPlatformFeedbackDraft,
   writePlatformFeedbackDraft,
} from "@/features/platform-feedback/data/platform-feedback-draft";
import { validateSubmission } from "@/features/platform-feedback/domain/platform-feedback.rules";
import {
   broadcastPlatformFeedbackHandled,
   subscribeToPlatformFeedbackHandled,
} from "@/features/platform-feedback/presentation/platform-feedback-channel";
import type { PendingPlatformFeedback } from "@/features/platform-feedback/domain/platform-feedback.types";

interface PlatformFeedbackPopupProps {
   feedback: PendingPlatformFeedback;
   userId: string;
}

export function PlatformFeedbackPopup({
   feedback,
   userId,
}: PlatformFeedbackPopupProps) {
   const router = useRouter();
   const pathname = usePathname();
   const [isOpen, setIsOpen] = useState(true);
   const [answers, setAnswers] = useState<Record<string, string>>({});
   const [errors, setErrors] = useState<Record<string, string>>({});
   const [isPending, startTransition] = useTransition();
   const handledFormIds = useRef<Set<string>>(new Set());
   const fieldRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
   const questionIdsKey = feedback.questions
      .map((question) => question.id)
      .join("\u0000");
   const questionIds = useMemo(
      () => questionIdsKey.split("\u0000"),
      [questionIdsKey]
   );

   const markHandled = useCallback(() => {
      handledFormIds.current.add(feedback.id);
      setIsOpen(false);
   }, [feedback.id]);

   useEffect(() => {
      const draft = readPlatformFeedbackDraft(feedback.id, userId, questionIds);
      setAnswers(draft ?? {});
      setErrors({});
      setIsOpen(!handledFormIds.current.has(feedback.id));
   }, [feedback.id, userId, questionIds]);

   useEffect(() => {
      const timer = window.setTimeout(() => {
         writePlatformFeedbackDraft(feedback.id, userId, questionIds, answers);
      }, 400);

      return () => window.clearTimeout(timer);
   }, [answers, feedback.id, userId, questionIds]);

   useEffect(() => {
      return subscribeToPlatformFeedbackHandled((formId) => {
         if (formId === feedback.id) {
            markHandled();
         }
      });
   }, [feedback.id, markHandled]);

   if (pathname?.startsWith("/admin") || pathname?.startsWith("/devboard")) {
      return null;
   }

   const handleDismiss = () => {
      if (feedback.isStrict || isPending) {
         return;
      }

      startTransition(async () => {
         const result = await dismissPlatformFeedbackAction({
            id: feedback.id,
         });

         if (!result.ok) {
            toast.error(result.message ?? "Could not close the feedback form.");
            return;
         }

         broadcastPlatformFeedbackHandled(feedback.id);
         markHandled();
         router.refresh();
      });
   };

   const handleSubmit = () => {
      const validation = validateSubmission(feedback.questions, answers);

      if (!validation.valid) {
         setErrors(validation.errors);
         toast.error("Please answer all required questions.");
         const firstInvalid = feedback.questions.find(
            (question) => validation.errors[question.id]
         );
         requestAnimationFrame(() => {
            if (firstInvalid) {
               fieldRefs.current[firstInvalid.id]?.focus();
            }
         });
         return;
      }

      setErrors({});

      startTransition(async () => {
         const result = await submitPlatformFeedbackResponseAction({
            formId: feedback.id,
            answers: feedback.questions.map((question) => ({
               questionId: question.id,
               value: answers[question.id] ?? "",
            })),
         });

         if (!result.ok) {
            toast.error(result.message ?? "Could not submit feedback.");
            return;
         }

         clearPlatformFeedbackDraft(feedback.id, userId);
         broadcastPlatformFeedbackHandled(feedback.id);
         markHandled();
         toast.success("Thanks for your feedback.");
         router.refresh();
      });
   };

   return (
      <Dialog
         open={isOpen}
         onOpenChange={(open) => {
            if (!open && !feedback.isStrict && !isPending) {
               handleDismiss();
            }
         }}
      >
         <DialogContent
            hideCloseButton={feedback.isStrict}
            overlayClassName="z-[80]"
            className="z-[80] flex max-h-[90vh] w-[calc(100%-2rem)] max-w-panel-md flex-col overflow-hidden rounded-2xl border-border-default bg-surface-primary p-0"
            onPointerDownOutside={(event) => {
               if (feedback.isStrict) event.preventDefault();
            }}
            onInteractOutside={(event) => {
               if (feedback.isStrict) event.preventDefault();
            }}
            onEscapeKeyDown={(event) => {
               if (feedback.isStrict) event.preventDefault();
            }}
         >
            <DialogHeader className="border-b border-border-subtle px-6 py-5 pr-12">
               <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle className="font-display text-xl leading-tight text-balance">
                     {feedback.title}
                  </DialogTitle>
                  {feedback.isStrict ? (
                     <span className="inline-flex items-center gap-1 rounded-full border border-border-default bg-surface-elevated px-2 py-0.5 text-meta font-semibold text-text-secondary">
                        <Lock aria-hidden="true" className="h-3 w-3" />
                        Required
                     </span>
                  ) : null}
               </div>
               {feedback.description ? (
                  <DialogDescription className="max-w-prose text-sm leading-relaxed text-pretty">
                     {feedback.description}
                  </DialogDescription>
               ) : null}
            </DialogHeader>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
               <ul className="space-y-4">
                  {feedback.questions.map((question, index) => {
                     const fieldId = `platform-feedback-${feedback.id}-${question.id}`;
                     const fieldError = errors[question.id];

                     return (
                        <li key={question.id} className="space-y-2">
                           <Label
                              htmlFor={fieldId}
                              className="flex items-start gap-1 text-sm leading-relaxed text-text-secondary"
                           >
                              <span className="font-bold text-text-tertiary">
                                 {index + 1}.
                              </span>
                              <span>
                                 {question.prompt}
                                 {question.isRequired ? (
                                    <span className="pl-1 text-feedback-error-text">
                                       *
                                    </span>
                                 ) : null}
                              </span>
                           </Label>
                           <Textarea
                              id={fieldId}
                              ref={(node) => {
                                 fieldRefs.current[question.id] = node;
                              }}
                              value={answers[question.id] ?? ""}
                              rows={3}
                              maxLength={4000}
                              placeholder="Type your answer..."
                              aria-required={question.isRequired}
                              aria-invalid={Boolean(fieldError)}
                              aria-describedby={
                                 fieldError ? `${fieldId}-error` : undefined
                              }
                              onChange={(event) => {
                                 setAnswers((current) => ({
                                    ...current,
                                    [question.id]: event.target.value,
                                 }));
                                 if (fieldError) {
                                    setErrors((current) => {
                                       const next = { ...current };
                                       delete next[question.id];
                                       return next;
                                    });
                                 }
                              }}
                           />
                           {fieldError ? (
                              <p
                                 id={`${fieldId}-error`}
                                 className="text-xs leading-relaxed text-feedback-error-text"
                              >
                                 {fieldError}
                              </p>
                           ) : null}
                        </li>
                     );
                  })}
               </ul>
            </div>

            <DialogFooter className="border-t border-border-subtle px-6 py-4">
               {!feedback.isStrict ? (
                  <Button
                     type="button"
                     variant="outline"
                     size="sm"
                     className="min-h-control-sm"
                     disabled={isPending}
                     onClick={handleDismiss}
                  >
                     Not now
                  </Button>
               ) : null}
               <Button
                  type="button"
                  size="sm"
                  className="min-h-control-sm"
                  disabled={isPending}
                  onClick={handleSubmit}
               >
                  {isPending ? (
                     <Loader2
                        aria-hidden="true"
                        className="h-3.5 w-3.5 animate-spin"
                     />
                  ) : null}
                  Submit feedback
               </Button>
            </DialogFooter>
         </DialogContent>
      </Dialog>
   );
}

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
import { Loader2, Lock, Star } from "lucide-react";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
   controlledOpen?: boolean;
   onSubmitted?: () => void;
   onDismissed?: () => void;
   skipRouteSuppress?: boolean;
}

export function PlatformFeedbackPopup({
   feedback,
   userId,
   controlledOpen,
   onSubmitted,
   onDismissed,
   skipRouteSuppress = false,
}: PlatformFeedbackPopupProps) {
   const router = useRouter();
   const pathname = usePathname();
   const isControlled = controlledOpen !== undefined;
   const challengeId = feedback.challengeContext?.id ?? null;
   const [isOpen, setIsOpen] = useState(controlledOpen ?? true);
   const [answers, setAnswers] = useState<Record<string, string>>({});
   const [errors, setErrors] = useState<Record<string, string>>({});
   const [isPending, startTransition] = useTransition();
   const handledFormKeys = useRef<Set<string>>(new Set());
   const fieldRefs = useRef<Record<string, HTMLElement | null>>({});
   const hasEditedDraft = useRef(false);
   const hasSubmittedLocally = useRef(false);
   const formScopeKey = `${feedback.id}:${challengeId ?? "PLATFORM"}`;
   const questionSignature = useMemo(
      () =>
         feedback.questions
            .map(
               (question) =>
                  `${question.id}:${question.type}:${question.options
                     .map((option) => option.id)
                     .join(",")}`
            )
            .join("|"),
      [feedback.questions]
   );

   const markHandled = useCallback(() => {
      handledFormKeys.current.add(formScopeKey);
      setIsOpen(false);
   }, [formScopeKey]);

   useEffect(() => {
      const draft = readPlatformFeedbackDraft(
         feedback.id,
         userId,
         questionSignature,
         Date.now(),
         challengeId
      );
      hasEditedDraft.current = false;
      hasSubmittedLocally.current = false;
      setAnswers(draft ?? {});
      setErrors({});
      if (isControlled) {
         setIsOpen(Boolean(controlledOpen));
      } else {
         setIsOpen(!handledFormKeys.current.has(formScopeKey));
      }
   }, [
      feedback.id,
      userId,
      questionSignature,
      challengeId,
      formScopeKey,
      isControlled,
      controlledOpen,
   ]);

   useEffect(() => {
      if (!hasEditedDraft.current) {
         return;
      }

      const timer = window.setTimeout(() => {
         writePlatformFeedbackDraft(
            feedback.id,
            userId,
            questionSignature,
            answers,
            challengeId
         );
      }, 400);

      return () => window.clearTimeout(timer);
   }, [answers, feedback.id, userId, questionSignature, challengeId]);

   useEffect(() => {
      return subscribeToPlatformFeedbackHandled(
         (incomingFormId, incomingChallengeId, event) => {
            if (
               incomingFormId === feedback.id &&
               (incomingChallengeId ?? null) === challengeId
            ) {
               markHandled();
               if (isControlled && !hasSubmittedLocally.current) {
                  if (
                     event?.submitted &&
                     feedback.kind === "CHALLENGE" &&
                     challengeId
                  ) {
                     onSubmitted?.();
                     router.refresh();
                  } else {
                     onDismissed?.();
                  }
               }
            }
         }
      );
   }, [
      feedback.id,
      feedback.kind,
      challengeId,
      markHandled,
      isControlled,
      onDismissed,
      onSubmitted,
      router,
   ]);

   if (
      !skipRouteSuppress &&
      (pathname?.startsWith("/admin") || pathname?.startsWith("/devboard"))
   ) {
      return null;
   }

   const handleDismiss = () => {
      if (feedback.isStrict || isPending) {
         return;
      }

      startTransition(async () => {
         const result = await dismissPlatformFeedbackAction({
            id: feedback.id,
            ...(challengeId ? { challengeId } : {}),
         });

         if (!result.ok) {
            toast.error(result.message ?? "Could not close the feedback form.");
            return;
         }

         if (hasEditedDraft.current) {
            writePlatformFeedbackDraft(
               feedback.id,
               userId,
               questionSignature,
               answers,
               challengeId
            );
         }
         broadcastPlatformFeedbackHandled(feedback.id, challengeId);
         markHandled();
         onDismissed?.();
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
            ...(challengeId ? { challengeId } : {}),
            answers: feedback.questions.flatMap<{
               questionId: string;
               value?: string;
               optionId?: string;
            }>((question) => {
               const answer = answers[question.id] ?? "";

               if (question.type === "CHOICE") {
                  return answer
                     ? [{ questionId: question.id, optionId: answer }]
                     : [];
               }

               if (question.type === "RATING") {
                  return answer
                     ? [{ questionId: question.id, value: answer }]
                     : [];
               }

               return [{ questionId: question.id, value: answer }];
            }),
         });

         if (!result.ok) {
            toast.error(result.message ?? "Could not submit feedback.");
            if (
               result.code === "FORM_NOT_ACTIVE" ||
               result.code === "FORM_NOT_FOUND"
            ) {
               router.refresh();
            }
            return;
         }

         clearPlatformFeedbackDraft(feedback.id, userId, challengeId);
         hasSubmittedLocally.current = true;
         broadcastPlatformFeedbackHandled(feedback.id, challengeId, {
            submitted: true,
         });
         markHandled();
         toast.success("Thanks for your feedback.");
         onSubmitted?.();
         router.refresh();
      });
   };

   const dialogOpen = isControlled ? Boolean(controlledOpen) : isOpen;

   return (
      <Dialog
         open={dialogOpen}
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
                  {feedback.challengeContext ? (
                     <span className="inline-flex items-center rounded-full border border-border-default bg-surface-elevated px-2.5 py-0.5 text-meta font-medium text-text-secondary">
                        {feedback.challengeContext.title}
                     </span>
                  ) : null}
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
                     const required = question.isRequired ? (
                        <span className="pl-1 text-feedback-error-text">*</span>
                     ) : null;

                     if (question.type === "CHOICE") {
                        return (
                           <li key={question.id} className="space-y-2">
                              <fieldset className="space-y-2">
                                 <legend
                                    id={`${fieldId}-prompt`}
                                    className="flex items-start gap-1 text-sm leading-relaxed text-text-secondary"
                                 >
                                    <span className="font-bold text-text-tertiary">
                                       {index + 1}.
                                    </span>
                                    <span>
                                       {question.prompt}
                                       {required}
                                    </span>
                                 </legend>
                                 <RadioGroup
                                    aria-labelledby={`${fieldId}-prompt`}
                                    aria-required={
                                       question.isRequired || undefined
                                    }
                                    aria-invalid={Boolean(fieldError)}
                                    aria-describedby={
                                       fieldError
                                          ? `${fieldId}-error`
                                          : undefined
                                    }
                                    value={answers[question.id] ?? ""}
                                    onValueChange={(value) => {
                                       hasEditedDraft.current = true;
                                       setAnswers((current) => ({
                                          ...current,
                                          [question.id]: value,
                                       }));
                                       if (fieldError) {
                                          setErrors((current) => {
                                             const next = { ...current };
                                             delete next[question.id];
                                             return next;
                                          });
                                       }
                                    }}
                                 >
                                    {question.options.map(
                                       (option, optionIndex) => (
                                          <Label
                                             key={option.id}
                                             htmlFor={`${fieldId}-${option.id}`}
                                             className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-input-field-border bg-input-field-bg px-3 py-2.5 text-sm leading-relaxed text-text-secondary transition-colors has-[[data-state=checked]]:border-border-focus has-[[data-state=checked]]:bg-surface-elevated"
                                          >
                                             <RadioGroupItem
                                                id={`${fieldId}-${option.id}`}
                                                value={option.id}
                                                ref={
                                                   optionIndex === 0
                                                      ? (node) => {
                                                           fieldRefs.current[
                                                              question.id
                                                           ] = node;
                                                        }
                                                      : undefined
                                                }
                                             />
                                             <span>{option.label}</span>
                                          </Label>
                                       )
                                    )}
                                 </RadioGroup>
                              </fieldset>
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
                     }

                     if (question.type === "RATING") {
                        return (
                           <li key={question.id} className="space-y-2">
                              <fieldset className="space-y-2">
                                 <legend
                                    id={`${fieldId}-prompt`}
                                    className="flex items-start gap-1 text-sm leading-relaxed text-text-secondary"
                                 >
                                    <span className="font-bold text-text-tertiary">
                                       {index + 1}.
                                    </span>
                                    <span>
                                       {question.prompt}
                                       {required}
                                    </span>
                                 </legend>
                                 <RadioGroup
                                    aria-labelledby={`${fieldId}-prompt`}
                                    aria-required={
                                       question.isRequired || undefined
                                    }
                                    aria-invalid={Boolean(fieldError)}
                                    aria-describedby={
                                       fieldError
                                          ? `${fieldId}-error`
                                          : undefined
                                    }
                                    value={answers[question.id] ?? ""}
                                    onValueChange={(value) => {
                                       hasEditedDraft.current = true;
                                       setAnswers((current) => ({
                                          ...current,
                                          [question.id]: value,
                                       }));
                                       if (fieldError) {
                                          setErrors((current) => {
                                             const next = { ...current };
                                             delete next[question.id];
                                             return next;
                                          });
                                       }
                                    }}
                                    className="grid grid-cols-5 gap-2"
                                 >
                                    {[1, 2, 3, 4, 5].map((score, idx) => {
                                       const value = String(score);
                                       return (
                                          <Label
                                             key={value}
                                             htmlFor={`${fieldId}-${value}`}
                                             className="flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-xl border border-input-field-border bg-input-field-bg px-2 py-2.5 text-sm font-semibold text-text-secondary transition-colors focus-within:ring-2 focus-within:ring-border-focus has-[[data-state=checked]]:border-border-focus has-[[data-state=checked]]:bg-surface-elevated has-[[data-state=checked]]:text-white"
                                          >
                                             <RadioGroupItem
                                                id={`${fieldId}-${value}`}
                                                value={value}
                                                className="sr-only"
                                                aria-label={`${score} out of 5`}
                                                ref={
                                                   idx === 0
                                                      ? (node) => {
                                                           fieldRefs.current[
                                                              question.id
                                                           ] = node;
                                                        }
                                                      : undefined
                                                }
                                             />
                                             <Star
                                                aria-hidden="true"
                                                className="h-3.5 w-3.5 text-amber-400"
                                             />
                                             <span>{score}</span>
                                          </Label>
                                       );
                                    })}
                                 </RadioGroup>
                              </fieldset>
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
                     }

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
                                 {required}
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
                                 hasEditedDraft.current = true;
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
                     className="min-h-control-sm whitespace-normal text-center"
                     disabled={isPending}
                     onClick={handleDismiss}
                  >
                     Not now
                  </Button>
               ) : null}
               <Button
                  type="button"
                  size="sm"
                  className="min-h-control-sm whitespace-normal text-center"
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

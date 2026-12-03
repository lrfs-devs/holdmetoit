"use client";

import { useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Loader2, Lock, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
   Dialog,
   DialogContent,
   DialogDescription,
   DialogFooter,
   DialogHeader,
   DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
   createPlatformFeedbackAction,
   updatePlatformFeedbackAction,
} from "@/features/platform-feedback/api/admin-platform-feedback.actions";
import type { AdminPlatformFeedbackSummary } from "@/features/platform-feedback/domain/platform-feedback.types";

import { PlatformFeedbackPreview } from "./platform-feedback-preview";

interface FeedbackFormEditorDialogProps {
   isOpen: boolean;
   form: AdminPlatformFeedbackSummary | null;
   onClose: () => void;
   onSaved: () => void;
}

interface QuestionRow {
   key: string;
   prompt: string;
   isRequired: boolean;
}

export function FeedbackFormEditorDialog({
   isOpen,
   form,
   onClose,
   onSaved,
}: FeedbackFormEditorDialogProps) {
   const [title, setTitle] = useState(form?.title ?? "");
   const [description, setDescription] = useState(form?.description ?? "");
   const [isStrict, setIsStrict] = useState(form?.isStrict ?? false);
   const [questions, setQuestions] = useState<QuestionRow[]>(() =>
      form
         ? form.questions.map((question) => ({
              key: question.id,
              prompt: question.prompt,
              isRequired: question.isRequired,
           }))
         : [{ key: "question-0", prompt: "", isRequired: true }]
   );
   const [error, setError] = useState<string | null>(null);
   const [isPending, startTransition] = useTransition();
   const titleRef = useRef<HTMLInputElement>(null);
   const firstQuestionRef = useRef<HTMLTextAreaElement>(null);

   const structureLocked = Boolean(form?.hasResponses);

   const updateQuestion = (index: number, patch: Partial<QuestionRow>) => {
      setQuestions((current) =>
         current.map((question, questionIndex) =>
            questionIndex === index ? { ...question, ...patch } : question
         )
      );
   };

   const addQuestion = () => {
      setQuestions((current) => [
         ...current,
         {
            key: `question-${Date.now()}-${current.length}`,
            prompt: "",
            isRequired: true,
         },
      ]);
   };

   const removeQuestion = (index: number) => {
      setQuestions((current) =>
         current.filter((_, questionIndex) => questionIndex !== index)
      );
   };

   const moveQuestion = (index: number, direction: -1 | 1) => {
      setQuestions((current) => {
         const target = index + direction;
         if (target < 0 || target >= current.length) return current;
         const next = [...current];
         [next[index], next[target]] = [next[target], next[index]];
         return next;
      });
   };

   const handleSubmit = () => {
      const trimmedTitle = title.trim();
      const cleanedQuestions = questions
         .map((question) => ({
            prompt: question.prompt.trim(),
            isRequired: question.isRequired,
         }))
         .filter((question) => question.prompt.length > 0);

      if (!trimmedTitle) {
         setError("A title is required.");
         titleRef.current?.focus();
         return;
      }

      if (cleanedQuestions.length === 0) {
         setError("Add at least one question.");
         firstQuestionRef.current?.focus();
         return;
      }

      setError(null);

      startTransition(async () => {
         if (form) {
            const result = await updatePlatformFeedbackAction({
               id: form.id,
               title: trimmedTitle,
               description: description.trim(),
               isStrict,
               ...(structureLocked ? {} : { questions: cleanedQuestions }),
            });

            if (!result.ok) {
               setError(result.message);
               return;
            }

            toast.success("Feedback form updated.");
         } else {
            const result = await createPlatformFeedbackAction({
               title: trimmedTitle,
               description: description.trim(),
               isStrict,
               questions: cleanedQuestions,
            });

            if (!result.ok) {
               setError(result.message);
               return;
            }

            toast.success("Feedback form created as a draft.");
         }

         onSaved();
         onClose();
      });
   };

   return (
      <Dialog
         open={isOpen}
         onOpenChange={(open) => {
            if (!open && !isPending) onClose();
         }}
      >
         <DialogContent className="flex max-h-[92vh] w-[calc(100%-2rem)] max-w-panel-xl flex-col overflow-hidden p-0">
            <DialogHeader className="border-b border-border-subtle px-6 py-5 pr-12">
               <DialogTitle className="font-display text-xl leading-tight text-balance">
                  {form ? "Edit feedback form" : "New feedback form"}
               </DialogTitle>
               <DialogDescription className="max-w-prose text-sm leading-relaxed text-pretty">
                  Free-text questions only. Publish the form from the list when
                  it is ready to appear for participants.
               </DialogDescription>
            </DialogHeader>

            <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[minmax(0,1fr)_22rem]">
               <div className="min-h-0 space-y-5 overflow-y-auto px-6 py-5">
                  {structureLocked ? (
                     <div className="flex items-start gap-2 text-sm leading-relaxed text-text-secondary">
                        <Lock
                           aria-hidden="true"
                           className="mt-0.5 h-4 w-4 shrink-0 text-text-tertiary"
                        />
                        <p>
                           Questions are locked because this form already has
                           responses. You can still edit the title, description,
                           and strict setting.
                        </p>
                     </div>
                  ) : null}

                  <div className="space-y-2">
                     <Label
                        htmlFor="platform-feedback-title"
                        className="text-sm"
                     >
                        Title
                     </Label>
                     <Input
                        id="platform-feedback-title"
                        ref={titleRef}
                        value={title}
                        maxLength={120}
                        aria-invalid={error === "A title is required."}
                        placeholder="e.g. Tell us about your study routine"
                        onChange={(event) => {
                           setTitle(event.target.value);
                           if (
                              event.target.value.trim() &&
                              error === "A title is required."
                           ) {
                              setError(null);
                           }
                        }}
                     />
                  </div>

                  <div className="space-y-2">
                     <Label
                        htmlFor="platform-feedback-description"
                        className="text-sm"
                     >
                        Description (optional)
                     </Label>
                     <Textarea
                        id="platform-feedback-description"
                        value={description}
                        rows={3}
                        maxLength={2000}
                        placeholder="Explain why this feedback matters or how answers will be used."
                        onChange={(event) => setDescription(event.target.value)}
                     />
                  </div>

                  <div className="flex items-center justify-between gap-4 border-b border-border-subtle pb-4">
                     <div>
                        <Label
                           htmlFor="platform-feedback-strict"
                           className="text-sm font-semibold text-white"
                        >
                           Strict feedback
                        </Label>
                        <p
                           id="platform-feedback-strict-help"
                           className="text-xs leading-relaxed text-text-tertiary"
                        >
                           Users cannot close the popup until every required
                           question is answered.
                        </p>
                     </div>
                     <Switch
                        id="platform-feedback-strict"
                        checked={isStrict}
                        onCheckedChange={setIsStrict}
                        aria-describedby="platform-feedback-strict-help"
                     />
                  </div>

                  <div className="space-y-3">
                     <div className="flex items-center justify-between">
                        <Label>Questions</Label>
                        <span className="text-meta font-sans-tabular text-text-tertiary">
                           {questions.length}/20
                        </span>
                     </div>

                     <div className="overflow-hidden rounded-xl border border-border-default">
                        <ul className="divide-y divide-border-subtle">
                           {questions.map((question, index) => (
                              <li key={question.key} className="space-y-3 p-4">
                                 <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span
                                       id={`question-label-${question.key}`}
                                       className="text-meta font-semibold uppercase tracking-wider text-text-tertiary"
                                    >
                                       Question {index + 1}
                                    </span>
                                    <div className="flex items-center gap-1 touch-manipulation">
                                       <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon"
                                          className="h-11 w-11 touch-manipulation sm:h-7 sm:w-7"
                                          disabled={
                                             structureLocked || index === 0
                                          }
                                          aria-label="Move question up"
                                          onClick={() =>
                                             moveQuestion(index, -1)
                                          }
                                       >
                                          <ArrowUp
                                             aria-hidden="true"
                                             className="h-3.5 w-3.5"
                                          />
                                       </Button>
                                       <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon"
                                          className="h-11 w-11 touch-manipulation sm:h-7 sm:w-7"
                                          disabled={
                                             structureLocked ||
                                             index === questions.length - 1
                                          }
                                          aria-label="Move question down"
                                          onClick={() => moveQuestion(index, 1)}
                                       >
                                          <ArrowDown
                                             aria-hidden="true"
                                             className="h-3.5 w-3.5"
                                          />
                                       </Button>
                                       <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon"
                                          className="h-11 w-11 touch-manipulation text-feedback-error-text sm:h-7 sm:w-7"
                                          disabled={
                                             structureLocked ||
                                             questions.length === 1
                                          }
                                          aria-label="Remove question"
                                          onClick={() => removeQuestion(index)}
                                       >
                                          <Trash2
                                             aria-hidden="true"
                                             className="h-3.5 w-3.5"
                                          />
                                       </Button>
                                    </div>
                                 </div>

                                 <Textarea
                                    ref={
                                       index === 0
                                          ? firstQuestionRef
                                          : undefined
                                    }
                                    aria-labelledby={`question-label-${question.key}`}
                                    value={question.prompt}
                                    rows={2}
                                    maxLength={500}
                                    disabled={structureLocked}
                                    placeholder="What should participants answer?"
                                    onChange={(event) =>
                                       updateQuestion(index, {
                                          prompt: event.target.value,
                                       })
                                    }
                                 />

                                 <Label
                                    htmlFor={`question-required-${question.key}`}
                                    className="flex items-center gap-2 text-sm text-text-secondary"
                                 >
                                    <Checkbox
                                       id={`question-required-${question.key}`}
                                       checked={question.isRequired}
                                       disabled={structureLocked}
                                       onCheckedChange={(checked) =>
                                          updateQuestion(index, {
                                             isRequired: checked === true,
                                          })
                                       }
                                    />
                                    Required
                                 </Label>
                              </li>
                           ))}
                        </ul>
                     </div>

                     {!structureLocked && questions.length < 20 ? (
                        <Button
                           type="button"
                           variant="outline"
                           size="sm"
                           className="h-11 px-3 text-xs sm:h-8"
                           onClick={addQuestion}
                        >
                           <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                           Add question
                        </Button>
                     ) : null}
                  </div>

                  {error ? (
                     <div
                        role="alert"
                        className="rounded-lg border border-feedback-error/40 bg-feedback-error-bg/30 p-3 text-sm leading-relaxed text-feedback-error-text"
                     >
                        {error}
                     </div>
                  ) : null}
               </div>

               <aside className="hidden min-h-0 overflow-y-auto border-l border-border-subtle bg-surface-secondary/30 p-5 lg:block">
                  <PlatformFeedbackPreview
                     title={title}
                     description={description}
                     isStrict={isStrict}
                     questions={questions}
                  />
               </aside>
            </div>

            <DialogFooter className="border-t border-border-subtle px-6 py-4">
               <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-control-sm"
                  disabled={isPending}
                  onClick={onClose}
               >
                  Cancel
               </Button>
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
                  {form ? "Save changes" : "Create draft"}
               </Button>
            </DialogFooter>
         </DialogContent>
      </Dialog>
   );
}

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
import {
   Select,
   SelectContent,
   SelectItem,
   SelectTrigger,
   SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
   createPlatformFeedbackAction,
   updatePlatformFeedbackAction,
} from "@/features/platform-feedback/api/admin-platform-feedback.actions";
import type {
   AdminPlatformFeedbackSummary,
   PlatformFeedbackKindValue,
   PlatformFeedbackQuestionType,
} from "@/features/platform-feedback/domain/platform-feedback.types";

import { PlatformFeedbackPreview } from "./platform-feedback-preview";

interface FeedbackFormEditorDialogProps {
   isOpen: boolean;
   form: AdminPlatformFeedbackSummary | null;
   defaultKind?: PlatformFeedbackKindValue;
   onClose: () => void;
   onSaved: () => void;
}

interface OptionRow {
   key: string;
   label: string;
}

interface QuestionRow {
   key: string;
   prompt: string;
   isRequired: boolean;
   type: PlatformFeedbackQuestionType;
   options: OptionRow[];
}

export function FeedbackFormEditorDialog({
   isOpen,
   form,
   defaultKind = "PLATFORM",
   onClose,
   onSaved,
}: FeedbackFormEditorDialogProps) {
   const isChallengeForm = (form?.kind ?? defaultKind) === "CHALLENGE";
   const keyCounter = useRef(0);
   const nextKey = (prefix: string) => {
      const key = `${prefix}-${Date.now()}-${keyCounter.current}`;
      keyCounter.current += 1;
      return key;
   };
   const [title, setTitle] = useState(form?.title ?? "");
   const [description, setDescription] = useState(form?.description ?? "");
   const [isStrict, setIsStrict] = useState(form?.isStrict ?? false);
   const [questions, setQuestions] = useState<QuestionRow[]>(() =>
      form
         ? form.questions.map((question) => ({
              key: question.id,
              prompt: question.prompt,
              isRequired: question.isRequired,
              type: question.type,
              options: question.options.map((option) => ({
                 key: option.id,
                 label: option.label,
              })),
           }))
         : [
              {
                 key: "question-0",
                 prompt: "",
                 isRequired: true,
                 type: "TEXT",
                 options: [],
              },
           ]
   );
   const [error, setError] = useState<string | null>(null);
   const [isPending, startTransition] = useTransition();
   const titleRef = useRef<HTMLInputElement>(null);
   const questionRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

   const structureLocked = Boolean(form?.hasResponses);

   const updateQuestion = (index: number, patch: Partial<QuestionRow>) => {
      setQuestions((current) =>
         current.map((question, questionIndex) =>
            questionIndex === index ? { ...question, ...patch } : question
         )
      );
   };

   const changeQuestionType = (
      index: number,
      type: PlatformFeedbackQuestionType
   ) => {
      setQuestions((current) =>
         current.map((question, questionIndex) => {
            if (questionIndex !== index) return question;

            if (type === "TEXT" || type === "RATING") {
               return { ...question, type };
            }

            const missing = Math.max(0, 2 - question.options.length);
            return {
               ...question,
               type,
               options: [
                  ...question.options,
                  ...Array.from({ length: missing }, () => ({
                     key: nextKey("option"),
                     label: "",
                  })),
               ],
            };
         })
      );
   };

   const addQuestion = () => {
      setQuestions((current) => [
         ...current,
         {
            key: nextKey("question"),
            prompt: "",
            isRequired: true,
            type: "TEXT",
            options: [],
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

   const updateOption = (
      questionIndex: number,
      optionIndex: number,
      label: string
   ) => {
      setQuestions((current) =>
         current.map((question, index) => {
            if (index !== questionIndex) return question;
            return {
               ...question,
               options: question.options.map((option, innerIndex) =>
                  innerIndex === optionIndex ? { ...option, label } : option
               ),
            };
         })
      );
   };

   const addOption = (questionIndex: number) => {
      setQuestions((current) =>
         current.map((question, index) => {
            if (index !== questionIndex || question.options.length >= 10) {
               return question;
            }
            return {
               ...question,
               options: [
                  ...question.options,
                  { key: nextKey("option"), label: "" },
               ],
            };
         })
      );
   };

   const removeOption = (questionIndex: number, optionIndex: number) => {
      setQuestions((current) =>
         current.map((question, index) => {
            if (index !== questionIndex || question.options.length <= 2) {
               return question;
            }
            return {
               ...question,
               options: question.options.filter(
                  (_, innerIndex) => innerIndex !== optionIndex
               ),
            };
         })
      );
   };

   const moveOption = (
      questionIndex: number,
      optionIndex: number,
      direction: -1 | 1
   ) => {
      setQuestions((current) =>
         current.map((question, index) => {
            if (index !== questionIndex) return question;
            const target = optionIndex + direction;
            if (target < 0 || target >= question.options.length) {
               return question;
            }
            const options = [...question.options];
            [options[optionIndex], options[target]] = [
               options[target],
               options[optionIndex],
            ];
            return { ...question, options };
         })
      );
   };

   const focusQuestion = (key: string) => {
      questionRefs.current[key]?.focus();
   };

   const handleSubmit = () => {
      const trimmedTitle = title.trim();

      if (!trimmedTitle) {
         setError("A title is required.");
         titleRef.current?.focus();
         return;
      }

      const populatedQuestions = questions.filter(
         (question) => question.prompt.trim().length > 0
      );

      if (populatedQuestions.length === 0) {
         setError("Add at least one question.");
         focusQuestion(questions[0]?.key ?? "");
         return;
      }

      const incompleteChoice = populatedQuestions.find(
         (question) =>
            question.type === "CHOICE" &&
            question.options.some((option) => !option.label.trim())
      );
      if (incompleteChoice) {
         setError("Every poll option needs a label.");
         focusQuestion(incompleteChoice.key);
         return;
      }

      const tooFewOptions = populatedQuestions.find(
         (question) =>
            question.type === "CHOICE" &&
            question.options.filter((option) => option.label.trim()).length < 2
      );
      if (tooFewOptions) {
         setError("A poll question needs at least two options.");
         focusQuestion(tooFewOptions.key);
         return;
      }

      const duplicateOptions = populatedQuestions.find((question) => {
         if (question.type !== "CHOICE") return false;
         const labels = question.options.map((option) =>
            option.label.trim().toLowerCase()
         );
         return new Set(labels).size !== labels.length;
      });
      if (duplicateOptions) {
         setError("Poll option labels must be unique.");
         focusQuestion(duplicateOptions.key);
         return;
      }

      const cleanedQuestions = populatedQuestions.map((question) => ({
         prompt: question.prompt.trim(),
         isRequired: question.isRequired,
         type: question.type,
         options:
            question.type === "CHOICE"
               ? question.options.map((option) => ({
                    label: option.label.trim(),
                 }))
               : [],
      }));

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
               kind: defaultKind,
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
                  {form
                     ? isChallengeForm
                        ? "Edit challenge feedback"
                        : "Edit feedback form"
                     : isChallengeForm
                       ? "Set up challenge feedback"
                       : "New feedback form"}
               </DialogTitle>
               <DialogDescription className="max-w-prose text-sm leading-relaxed text-pretty">
                  {isChallengeForm
                     ? "Written answers, single-choice polls, and 1–5 ratings shown to participants after a challenge wraps up."
                     : "Written answers, single-choice polls, and 1–5 ratings. Publish the form from the list when it is ready to appear for participants."}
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
                                    ref={(node) => {
                                       questionRefs.current[question.key] =
                                          node;
                                    }}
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

                                 <div className="flex flex-wrap items-end justify-between gap-3">
                                    <div className="space-y-1.5">
                                       <Label
                                          htmlFor={`question-type-${question.key}`}
                                          className="text-sm text-text-secondary"
                                       >
                                          Answer type
                                       </Label>
                                       <Select
                                          value={question.type}
                                          disabled={structureLocked}
                                          onValueChange={(value) =>
                                             changeQuestionType(
                                                index,
                                                value as PlatformFeedbackQuestionType
                                             )
                                          }
                                       >
                                          <SelectTrigger
                                             id={`question-type-${question.key}`}
                                             className="h-11 w-full sm:h-8 sm:w-44"
                                          >
                                             <SelectValue />
                                          </SelectTrigger>
                                          <SelectContent>
                                             <SelectItem value="TEXT">
                                                Written answer
                                             </SelectItem>
                                             <SelectItem value="CHOICE">
                                                Single-choice poll
                                             </SelectItem>
                                             <SelectItem value="RATING">
                                                Rating (1–5)
                                             </SelectItem>
                                          </SelectContent>
                                       </Select>
                                    </div>

                                    <Label
                                       htmlFor={`question-required-${question.key}`}
                                       className="flex min-h-11 items-center gap-2 text-sm text-text-secondary sm:min-h-0"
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
                                 </div>

                                 {question.type === "CHOICE" ? (
                                    <fieldset className="space-y-2">
                                       <legend className="text-meta font-semibold uppercase tracking-wider text-text-tertiary">
                                          Options
                                       </legend>
                                       <ul className="space-y-2">
                                          {question.options.map(
                                             (option, optionIndex) => (
                                                <li
                                                   key={option.key}
                                                   className="flex items-center gap-1.5"
                                                >
                                                   <Input
                                                      value={option.label}
                                                      maxLength={120}
                                                      disabled={structureLocked}
                                                      aria-label={`Question ${
                                                         index + 1
                                                      } option ${
                                                         optionIndex + 1
                                                      }`}
                                                      placeholder={`Option ${
                                                         optionIndex + 1
                                                      }`}
                                                      className="h-11 sm:h-9"
                                                      onChange={(event) =>
                                                         updateOption(
                                                            index,
                                                            optionIndex,
                                                            event.target.value
                                                         )
                                                      }
                                                   />
                                                   <Button
                                                      type="button"
                                                      variant="ghost"
                                                      size="icon"
                                                      className="h-11 w-11 shrink-0 touch-manipulation sm:h-7 sm:w-7"
                                                      disabled={
                                                         structureLocked ||
                                                         optionIndex === 0
                                                      }
                                                      aria-label={`Move option ${
                                                         optionIndex + 1
                                                      } up`}
                                                      onClick={() =>
                                                         moveOption(
                                                            index,
                                                            optionIndex,
                                                            -1
                                                         )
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
                                                      className="h-11 w-11 shrink-0 touch-manipulation sm:h-7 sm:w-7"
                                                      disabled={
                                                         structureLocked ||
                                                         optionIndex ===
                                                            question.options
                                                               .length -
                                                               1
                                                      }
                                                      aria-label={`Move option ${
                                                         optionIndex + 1
                                                      } down`}
                                                      onClick={() =>
                                                         moveOption(
                                                            index,
                                                            optionIndex,
                                                            1
                                                         )
                                                      }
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
                                                      className="h-11 w-11 shrink-0 touch-manipulation text-feedback-error-text sm:h-7 sm:w-7"
                                                      disabled={
                                                         structureLocked ||
                                                         question.options
                                                            .length <= 2
                                                      }
                                                      aria-label={`Remove option ${
                                                         optionIndex + 1
                                                      }`}
                                                      onClick={() =>
                                                         removeOption(
                                                            index,
                                                            optionIndex
                                                         )
                                                      }
                                                   >
                                                      <Trash2
                                                         aria-hidden="true"
                                                         className="h-3.5 w-3.5"
                                                      />
                                                   </Button>
                                                </li>
                                             )
                                          )}
                                       </ul>
                                       {!structureLocked &&
                                       question.options.length < 10 ? (
                                          <Button
                                             type="button"
                                             variant="ghost"
                                             size="sm"
                                             className="h-11 px-2 text-xs sm:h-8"
                                             onClick={() => addOption(index)}
                                          >
                                             <Plus
                                                aria-hidden="true"
                                                className="h-3.5 w-3.5"
                                             />
                                             Add option
                                          </Button>
                                       ) : null}
                                    </fieldset>
                                 ) : null}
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

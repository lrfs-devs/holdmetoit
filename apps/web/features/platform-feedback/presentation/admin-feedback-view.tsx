"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
   CheckCircle2,
   CopyPlus,
   History,
   Lock,
   Pencil,
   Plus,
   Send,
   Trash2,
   Trophy,
} from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/state/empty-state";
import {
   AlertDialog,
   AlertDialogAction,
   AlertDialogCancel,
   AlertDialogContent,
   AlertDialogDescription,
   AlertDialogFooter,
   AlertDialogHeader,
   AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
   createChallengeFeedbackVersionAction,
   deletePlatformFeedbackAction,
   setPlatformFeedbackStatusAction,
} from "@/features/platform-feedback/api/admin-platform-feedback.actions";
import type {
   AdminPlatformFeedbackSummary,
   PlatformFeedbackKindValue,
} from "@/features/platform-feedback/domain/platform-feedback.types";
import { formatResponseCount } from "@/features/platform-feedback/domain/platform-feedback.rules";

import { FeedbackFormEditorDialog } from "./feedback-form-editor-dialog";
import { PlatformFeedbackResponsesSheet } from "./platform-feedback-responses-sheet";

interface AdminFeedbackViewProps {
   initialForms: AdminPlatformFeedbackSummary[];
}

function formatUpdatedAt(value: string): string {
   return new Date(value).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
   });
}

function statusBadge(form: AdminPlatformFeedbackSummary) {
   if (form.status === "ACTIVE") {
      return (
         <Badge variant="credit" className="uppercase tracking-wide">
            Active
         </Badge>
      );
   }

   if (form.status === "CLOSED") {
      return (
         <Badge variant="outline" className="uppercase tracking-wide">
            Closed
         </Badge>
      );
   }

   return (
      <Badge variant="secondary" className="uppercase tracking-wide">
         Draft
      </Badge>
   );
}

export function AdminFeedbackView({ initialForms }: AdminFeedbackViewProps) {
   const router = useRouter();
   const [editorOpen, setEditorOpen] = useState(false);
   const [editorDefaultKind, setEditorDefaultKind] =
      useState<PlatformFeedbackKindValue>("PLATFORM");
   const [editingForm, setEditingForm] =
      useState<AdminPlatformFeedbackSummary | null>(null);
   const [responsesForm, setResponsesForm] =
      useState<AdminPlatformFeedbackSummary | null>(null);
   const [deleteTarget, setDeleteTarget] =
      useState<AdminPlatformFeedbackSummary | null>(null);
   const [showChallengeHistory, setShowChallengeHistory] = useState(false);
   const [isPending, startTransition] = useTransition();
   const headingRef = useRef<HTMLHeadingElement>(null);

   const { primaryChallengeForm, previousChallengeForms, platformForms } =
      useMemo(() => {
         const challenge = initialForms.filter(
            (form) => form.kind === "CHALLENGE"
         );
         const platform = initialForms.filter(
            (form) => form.kind !== "CHALLENGE"
         );

         const preferred =
            challenge.find((form) => form.status === "ACTIVE") ??
            challenge.find((form) => form.status === "DRAFT") ??
            challenge[0] ??
            null;

         const previous = preferred
            ? challenge.filter((form) => form.id !== preferred.id)
            : [];

         return {
            primaryChallengeForm: preferred,
            previousChallengeForms: previous,
            platformForms: platform,
         };
      }, [initialForms]);

   const openCreate = (kind: PlatformFeedbackKindValue = "PLATFORM") => {
      setEditorDefaultKind(kind);
      setEditingForm(null);
      setEditorOpen(true);
   };

   const openEdit = (form: AdminPlatformFeedbackSummary) => {
      setEditorDefaultKind(form.kind);
      setEditingForm(form);
      setEditorOpen(true);
   };

   const handleCreateChallengeVersion = (
      form: AdminPlatformFeedbackSummary
   ) => {
      startTransition(async () => {
         const result = await createChallengeFeedbackVersionAction({
            id: form.id,
         });

         if (!result.ok) {
            toast.error(result.message);
            return;
         }

         toast.success(
            "New challenge feedback draft created. Edit its questions and publish when ready."
         );
         router.refresh();
      });
   };

   const handleStatusChange = (form: AdminPlatformFeedbackSummary) => {
      const nextStatus =
         form.status === "DRAFT"
            ? "ACTIVE"
            : form.status === "ACTIVE"
              ? "CLOSED"
              : "ACTIVE";

      startTransition(async () => {
         const result = await setPlatformFeedbackStatusAction({
            id: form.id,
            status: nextStatus,
         });

         if (!result.ok) {
            toast.error(result.message);
            return;
         }

         toast.success(
            nextStatus === "ACTIVE"
               ? "Feedback form published."
               : "Feedback form closed."
         );
         router.refresh();
      });
   };

   const handleDelete = () => {
      if (!deleteTarget) return;

      startTransition(async () => {
         const result = await deletePlatformFeedbackAction({
            id: deleteTarget.id,
         });

         if (!result.ok) {
            toast.error(result.message);
            return;
         }

         toast.success("Feedback form deleted.");
         setDeleteTarget(null);
         router.refresh();
         requestAnimationFrame(() => headingRef.current?.focus());
      });
   };

   return (
      <div className="space-y-6">
         <div className="flex flex-col gap-4 border-b border-border-subtle pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
               <div className="flex flex-wrap items-center gap-3">
                  <h1
                     ref={headingRef}
                     tabIndex={-1}
                     className="text-xl font-bold font-display text-white tracking-tight sm:text-2xl"
                  >
                     Platform Feedback
                  </h1>
                  <Badge variant="secondary">
                     {platformForms.length} form
                     {platformForms.length === 1 ? "" : "s"}
                  </Badge>
               </div>
               <p className="mt-1 max-w-prose text-sm leading-relaxed text-text-tertiary text-pretty">
                  Write a form, publish it to logged-in members, and read each
                  answer next to their platform username.
               </p>
            </div>

            <Button
               type="button"
               size="sm"
               className="h-9 min-h-control-sm shrink-0 px-4 text-sm font-semibold"
               onClick={() => openCreate("PLATFORM")}
            >
               <Plus aria-hidden="true" className="h-3.5 w-3.5" />
               New feedback
            </Button>
         </div>

         <section
            aria-labelledby="challenge-feedback-admin-heading"
            className="rounded-2xl border border-border-default bg-surface-primary p-5"
         >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
               <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                     <span className="inline-flex items-center gap-1.5 text-meta font-semibold uppercase tracking-wider text-text-tertiary">
                        <Trophy aria-hidden="true" className="h-3.5 w-3.5" />
                        Challenge Feedback
                     </span>
                     {primaryChallengeForm ? (
                        <>
                           {statusBadge(primaryChallengeForm)}
                           {primaryChallengeForm.isStrict ? (
                              <Badge variant="outline">
                                 <Lock aria-hidden="true" className="h-3 w-3" />
                                 Strict
                              </Badge>
                           ) : null}
                        </>
                     ) : null}
                  </div>

                  {primaryChallengeForm ? (
                     <>
                        <h2
                           id="challenge-feedback-admin-heading"
                           className="truncate text-body font-semibold leading-snug text-white"
                        >
                           {primaryChallengeForm.title}
                        </h2>
                        <p className="text-sm leading-relaxed text-text-tertiary">
                           {primaryChallengeForm.description ||
                              "Shown to enrolled participants after a challenge wraps up."}{" "}
                           · {primaryChallengeForm.questions.length} question
                           {primaryChallengeForm.questions.length === 1
                              ? ""
                              : "s"}{" "}
                           ·{" "}
                           {formatResponseCount(
                              primaryChallengeForm.responseCount
                           )}{" "}
                           · Updated{" "}
                           {formatUpdatedAt(primaryChallengeForm.updatedAt)}
                        </p>
                     </>
                  ) : (
                     <>
                        <h2
                           id="challenge-feedback-admin-heading"
                           className="text-body font-semibold leading-snug text-white"
                        >
                           No challenge feedback form configured
                        </h2>
                        <p className="text-sm leading-relaxed text-text-tertiary">
                           Create the post-challenge survey shown inside
                           Challenge Wrapped and across sessions until
                           submitted.
                        </p>
                     </>
                  )}
               </div>

               <div className="flex flex-wrap items-center gap-2 touch-manipulation shrink-0">
                  {primaryChallengeForm ? (
                     <>
                        <Button
                           type="button"
                           variant="outline"
                           size="sm"
                           className="h-11 px-3 text-xs sm:h-8"
                           onClick={() => openEdit(primaryChallengeForm)}
                        >
                           <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                           Edit challenge feedback
                        </Button>
                        <Button
                           type="button"
                           variant="outline"
                           size="sm"
                           className="h-11 px-3 text-xs sm:h-8"
                           onClick={() =>
                              setResponsesForm(primaryChallengeForm)
                           }
                        >
                           <Send aria-hidden="true" className="h-3.5 w-3.5" />
                           Responses
                           {primaryChallengeForm.responseCount > 0
                              ? ` (${primaryChallengeForm.responseCount})`
                              : ""}
                        </Button>
                        {primaryChallengeForm.hasResponses ? (
                           <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-11 px-3 text-xs sm:h-8"
                              disabled={isPending}
                              onClick={() =>
                                 handleCreateChallengeVersion(
                                    primaryChallengeForm
                                 )
                              }
                           >
                              <CopyPlus
                                 aria-hidden="true"
                                 className="h-3.5 w-3.5"
                              />
                              New version
                           </Button>
                        ) : null}
                        <Button
                           type="button"
                           variant={
                              primaryChallengeForm.status === "ACTIVE"
                                 ? "secondary"
                                 : "default"
                           }
                           size="sm"
                           className="h-11 px-3 text-xs sm:h-8"
                           disabled={isPending}
                           onClick={() =>
                              handleStatusChange(primaryChallengeForm)
                           }
                        >
                           {primaryChallengeForm.status === "CLOSED" ? (
                              <CheckCircle2
                                 aria-hidden="true"
                                 className="h-3.5 w-3.5"
                              />
                           ) : null}
                           {primaryChallengeForm.status === "DRAFT"
                              ? "Publish"
                              : primaryChallengeForm.status === "ACTIVE"
                                ? "Close"
                                : "Reopen"}
                        </Button>
                     </>
                  ) : (
                     <Button
                        type="button"
                        size="sm"
                        className="h-9 min-h-control-sm px-4 text-xs font-semibold"
                        onClick={() => openCreate("CHALLENGE")}
                     >
                        <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                        Set up challenge feedback
                     </Button>
                  )}
               </div>
            </div>

            {previousChallengeForms.length > 0 ? (
               <div className="mt-4 border-t border-border-subtle pt-3">
                  <button
                     type="button"
                     onClick={() => setShowChallengeHistory((prev) => !prev)}
                     className="inline-flex items-center gap-1.5 text-xs font-medium text-text-tertiary hover:text-text-primary transition-colors cursor-pointer"
                  >
                     <History aria-hidden="true" className="h-3.5 w-3.5" />
                     {showChallengeHistory ? "Hide" : "Show"} previous challenge
                     feedback versions ({previousChallengeForms.length})
                  </button>

                  {showChallengeHistory ? (
                     <div className="mt-3 divide-y divide-border-subtle rounded-xl border border-border-subtle bg-surface-secondary/30">
                        {previousChallengeForms.map((pastForm) => (
                           <div
                              key={pastForm.id}
                              className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
                           >
                              <div className="min-w-0">
                                 <span className="font-medium text-white">
                                    {pastForm.title}
                                 </span>
                                 <span className="ml-2 text-text-tertiary">
                                    {formatResponseCount(
                                       pastForm.responseCount
                                    )}{" "}
                                    · Updated{" "}
                                    {formatUpdatedAt(pastForm.updatedAt)}
                                 </span>
                              </div>
                              <div className="flex items-center gap-2">
                                 <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 px-2.5 text-xs"
                                    onClick={() => setResponsesForm(pastForm)}
                                 >
                                    Responses
                                    {pastForm.responseCount > 0
                                       ? ` (${pastForm.responseCount})`
                                       : ""}
                                 </Button>
                                 {pastForm.status === "DRAFT" ? (
                                    <Button
                                       type="button"
                                       variant="outline"
                                       size="sm"
                                       className="h-8 px-2.5 text-xs"
                                       onClick={() => openEdit(pastForm)}
                                    >
                                       Edit draft
                                    </Button>
                                 ) : null}
                                 <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 px-2.5 text-xs"
                                    disabled={isPending}
                                    onClick={() => handleStatusChange(pastForm)}
                                 >
                                    Reopen
                                 </Button>
                              </div>
                           </div>
                        ))}
                     </div>
                  ) : null}
               </div>
            ) : null}
         </section>

         {platformForms.length === 0 ? (
            <EmptyState
               title="No feedback forms yet"
               description="Create your first platform feedback form with written, poll, or rating questions, then publish it to start collecting responses."
               action={
                  <Button
                     type="button"
                     size="sm"
                     className="min-h-control-sm"
                     onClick={() => openCreate("PLATFORM")}
                  >
                     <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                     Create feedback
                  </Button>
               }
            />
         ) : (
            <div className="overflow-hidden rounded-2xl border border-border-default bg-surface-primary">
               <div className="hidden grid-cols-[minmax(0,1fr)_6rem_5rem_5rem_7rem_auto] gap-4 border-b border-border-subtle px-5 py-3 lg:grid">
                  <span className="text-meta font-semibold uppercase tracking-wider text-text-tertiary">
                     Form
                  </span>
                  <span className="text-meta font-semibold uppercase tracking-wider text-text-tertiary">
                     Status
                  </span>
                  <span className="text-meta font-semibold uppercase tracking-wider text-text-tertiary">
                     Questions
                  </span>
                  <span className="text-meta font-semibold uppercase tracking-wider text-text-tertiary">
                     Responses
                  </span>
                  <span className="text-meta font-semibold uppercase tracking-wider text-text-tertiary">
                     Updated
                  </span>
                  <span className="text-right text-meta font-semibold uppercase tracking-wider text-text-tertiary">
                     Actions
                  </span>
               </div>

               <ul className="divide-y divide-border-subtle">
                  {platformForms.map((form) => {
                     const nextLabel =
                        form.status === "DRAFT"
                           ? "Publish"
                           : form.status === "ACTIVE"
                             ? "Close"
                             : "Reopen";

                     return (
                        <li
                           key={form.id}
                           className="grid gap-3 px-5 py-4 transition-colors hover:bg-surface-secondary/40 lg:grid-cols-[minmax(0,1fr)_6rem_5rem_5rem_7rem_auto] lg:items-center lg:gap-4"
                        >
                           <div className="min-w-0">
                              <div className="flex items-start justify-between gap-3">
                                 <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                       <h2 className="truncate text-body font-semibold leading-snug text-white">
                                          {form.title}
                                       </h2>
                                       {form.isStrict ? (
                                          <Badge variant="outline">
                                             <Lock
                                                aria-hidden="true"
                                                className="h-3 w-3"
                                             />
                                             Strict
                                          </Badge>
                                       ) : null}
                                    </div>
                                    {form.description ? (
                                       <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-text-tertiary">
                                          {form.description}
                                       </p>
                                    ) : null}
                                 </div>
                                 <div className="shrink-0 lg:hidden">
                                    {statusBadge(form)}
                                 </div>
                              </div>

                              <p className="mt-1 text-meta uppercase tracking-wider text-text-tertiary font-sans-tabular lg:hidden">
                                 {form.questions.length} question
                                 {form.questions.length === 1 ? "" : "s"} ·{" "}
                                 {formatResponseCount(form.responseCount)} ·
                                 Updated {formatUpdatedAt(form.updatedAt)}
                              </p>
                           </div>

                           <div className="hidden lg:block">
                              {statusBadge(form)}
                           </div>

                           <div className="hidden text-sm font-sans-tabular text-text-secondary lg:block">
                              {form.questions.length}
                           </div>

                           <div className="hidden text-sm font-sans-tabular text-text-secondary lg:block">
                              {form.responseCount}
                           </div>

                           <div className="hidden text-meta font-sans-tabular text-text-tertiary lg:block">
                              {formatUpdatedAt(form.updatedAt)}
                           </div>

                           <div className="flex flex-wrap items-center gap-2 touch-manipulation lg:justify-end">
                              <Button
                                 type="button"
                                 variant="outline"
                                 size="sm"
                                 className="h-11 px-3 text-xs sm:h-8"
                                 onClick={() => openEdit(form)}
                              >
                                 <Pencil
                                    aria-hidden="true"
                                    className="h-3.5 w-3.5"
                                 />
                                 Edit
                              </Button>
                              <Button
                                 type="button"
                                 variant="outline"
                                 size="sm"
                                 className="h-11 px-3 text-xs sm:h-8"
                                 onClick={() => setResponsesForm(form)}
                              >
                                 <Send
                                    aria-hidden="true"
                                    className="h-3.5 w-3.5"
                                 />
                                 Responses
                                 {form.responseCount > 0
                                    ? ` (${form.responseCount})`
                                    : ""}
                              </Button>
                              <Button
                                 type="button"
                                 variant={
                                    form.status === "ACTIVE"
                                       ? "secondary"
                                       : "default"
                                 }
                                 size="sm"
                                 className="h-11 px-3 text-xs sm:h-8"
                                 disabled={isPending}
                                 onClick={() => handleStatusChange(form)}
                              >
                                 {form.status === "CLOSED" ? (
                                    <CheckCircle2
                                       aria-hidden="true"
                                       className="h-3.5 w-3.5"
                                    />
                                 ) : null}
                                 {nextLabel}
                              </Button>
                              <Button
                                 type="button"
                                 variant="destructive"
                                 size="sm"
                                 className="h-11 px-3 text-xs sm:h-8"
                                 aria-label={`Delete ${form.title}`}
                                 onClick={() => setDeleteTarget(form)}
                              >
                                 <Trash2
                                    aria-hidden="true"
                                    className="h-3.5 w-3.5"
                                 />
                              </Button>
                           </div>
                        </li>
                     );
                  })}
               </ul>
            </div>
         )}

         {editorOpen ? (
            <FeedbackFormEditorDialog
               key={editingForm?.id ?? `new-feedback-${editorDefaultKind}`}
               isOpen={editorOpen}
               form={editingForm}
               defaultKind={editorDefaultKind}
               onClose={() => {
                  setEditorOpen(false);
                  setEditingForm(null);
               }}
               onSaved={() => router.refresh()}
            />
         ) : null}

         <PlatformFeedbackResponsesSheet
            form={responsesForm}
            isOpen={Boolean(responsesForm)}
            onClose={() => setResponsesForm(null)}
         />

         <AlertDialog
            open={Boolean(deleteTarget)}
            onOpenChange={(open) => {
               if (!open) setDeleteTarget(null);
            }}
         >
            <AlertDialogContent>
               <AlertDialogHeader>
                  <AlertDialogTitle>Delete feedback form?</AlertDialogTitle>
                  <AlertDialogDescription>
                     This permanently deletes “{deleteTarget?.title}” and all of
                     its questions and responses. This action cannot be undone.
                  </AlertDialogDescription>
               </AlertDialogHeader>
               <AlertDialogFooter>
                  <AlertDialogCancel disabled={isPending}>
                     Cancel
                  </AlertDialogCancel>
                  <AlertDialogAction
                     disabled={isPending}
                     onClick={(event) => {
                        event.preventDefault();
                        handleDelete();
                     }}
                  >
                     Delete form
                  </AlertDialogAction>
               </AlertDialogFooter>
            </AlertDialogContent>
         </AlertDialog>
      </div>
   );
}

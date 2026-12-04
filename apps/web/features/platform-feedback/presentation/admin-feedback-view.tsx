"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Lock, Pencil, Plus, Send, Trash2 } from "lucide-react";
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
   deletePlatformFeedbackAction,
   setPlatformFeedbackStatusAction,
} from "@/features/platform-feedback/api/admin-platform-feedback.actions";
import type { AdminPlatformFeedbackSummary } from "@/features/platform-feedback/domain/platform-feedback.types";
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
   const [editingForm, setEditingForm] =
      useState<AdminPlatformFeedbackSummary | null>(null);
   const [responsesForm, setResponsesForm] =
      useState<AdminPlatformFeedbackSummary | null>(null);
   const [deleteTarget, setDeleteTarget] =
      useState<AdminPlatformFeedbackSummary | null>(null);
   const [isPending, startTransition] = useTransition();
   const headingRef = useRef<HTMLHeadingElement>(null);

   const openCreate = () => {
      setEditingForm(null);
      setEditorOpen(true);
   };

   const openEdit = (form: AdminPlatformFeedbackSummary) => {
      setEditingForm(form);
      setEditorOpen(true);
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
                     {initialForms.length} form
                     {initialForms.length === 1 ? "" : "s"}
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
               onClick={openCreate}
            >
               <Plus aria-hidden="true" className="h-3.5 w-3.5" />
               New feedback
            </Button>
         </div>

         {initialForms.length === 0 ? (
            <EmptyState
               title="No feedback forms yet"
               description="Create your first platform feedback form with written or poll questions, then publish it to start collecting responses."
               action={
                  <Button
                     type="button"
                     size="sm"
                     className="min-h-control-sm"
                     onClick={openCreate}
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
                  {initialForms.map((form) => {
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
               key={editingForm?.id ?? "new-feedback"}
               isOpen={editorOpen}
               form={editingForm}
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

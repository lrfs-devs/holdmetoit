"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { SaveAnnouncementScheduleInput } from "../domain/announcement.schema";
import type { AnnouncementScheduleView } from "../domain/announcement.types";
import {
   combineLeadHours,
   combineOffset,
   isLeadHoursValid,
   isOffsetWithinBounds,
   splitLeadHours,
   splitOffset,
   type LeadUnit,
   type OffsetDirection,
   type OffsetUnit,
} from "../domain/schedule-format";

interface OffsetControl {
   direction: OffsetDirection;
   amount: string;
   unit: OffsetUnit;
}

interface LeadControl {
   amount: string;
   unit: LeadUnit;
}

const SELECT_CLASS =
   "h-11 rounded-xl border border-input-field-border bg-input-field-bg px-3 text-sm text-input-field-text outline-none focus-visible:ring-2 focus-visible:ring-border-focus disabled:cursor-not-allowed disabled:opacity-50";

const BASE_OFFSET_UNITS: Array<{ value: OffsetUnit; label: string }> = [
   { value: "minutes", label: "minutes" },
   { value: "hours", label: "hours" },
   { value: "days", label: "days" },
];

function offsetUnitOptions(current: OffsetUnit) {
   return current === "seconds"
      ? [...BASE_OFFSET_UNITS, { value: "seconds" as const, label: "seconds" }]
      : BASE_OFFSET_UNITS;
}

function toOffsetControl(
   seconds: number | null | undefined,
   zeroDirection: "at" | "after"
): OffsetControl {
   const parsed = splitOffset(seconds, zeroDirection);
   return {
      direction: parsed.direction,
      amount: String(parsed.amount),
      unit: parsed.unit,
   };
}

function toLeadControl(hours: number): LeadControl {
   const parsed = splitLeadHours(hours);
   return { amount: String(parsed.amount), unit: parsed.unit };
}

function parseAmount(value: string): number {
   if (value.trim() === "") {
      throw new Error("Enter a number for each timing value.");
   }
   const parsed = Number(value);
   if (!Number.isFinite(parsed) || parsed < 0) {
      throw new Error("Timing values must be zero or greater.");
   }
   return parsed;
}

function TimingRow({
   title,
   description,
   children,
}: {
   title: string;
   description: string;
   children: React.ReactNode;
}) {
   return (
      <div className="grid grid-cols-1 items-center gap-3 py-4 md:grid-cols-[minmax(0,1fr)_auto]">
         <div className="min-w-0">
            <p className="text-sm font-medium text-text-primary">{title}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-text-muted">
               {description}
            </p>
         </div>
         <div className="flex flex-wrap items-center gap-2 text-[13px] text-text-secondary md:justify-end">
            {children}
         </div>
      </div>
   );
}

export function TimingPanel({
   schedule,
   reminderLeadHours,
   saving,
   onSave,
}: {
   schedule: AnnouncementScheduleView;
   reminderLeadHours: number;
   saving: boolean;
   onSave: (input: SaveAnnouncementScheduleInput) => Promise<boolean>;
}) {
   const [created, setCreated] = React.useState<OffsetControl>(() =>
      toOffsetControl(schedule.createdLeadSec, "after")
   );
   const [started, setStarted] = React.useState<OffsetControl>(() =>
      toOffsetControl(schedule.startedOffsetSec, "at")
   );
   const [ended, setEnded] = React.useState<OffsetControl>(() =>
      toOffsetControl(schedule.endedOffsetSec, "at")
   );
   const [lead, setLead] = React.useState<LeadControl>(() =>
      toLeadControl(reminderLeadHours)
   );
   const [dirty, setDirty] = React.useState(false);
   const [error, setError] = React.useState<string | null>(null);

   React.useEffect(() => {
      setCreated(toOffsetControl(schedule.createdLeadSec, "after"));
      setStarted(toOffsetControl(schedule.startedOffsetSec, "at"));
      setEnded(toOffsetControl(schedule.endedOffsetSec, "at"));
      setLead(toLeadControl(reminderLeadHours));
      setDirty(false);
      setError(null);
   }, [
      schedule.createdLeadSec,
      schedule.startedOffsetSec,
      schedule.endedOffsetSec,
      reminderLeadHours,
   ]);

   const markDirty = () => {
      setDirty(true);
      setError(null);
   };

   const handleSave = async () => {
      setError(null);
      try {
         const createdSec = combineOffset(
            created.direction,
            parseAmount(created.amount),
            created.unit
         );
         if (!isOffsetWithinBounds("createdLeadSec", createdSec)) {
            throw new Error(
               "Creation timing must be between 1 day before and 7 days after creation."
            );
         }

         const startedSec =
            started.direction === "at"
               ? 0
               : combineOffset(
                    started.direction,
                    parseAmount(started.amount),
                    started.unit
                 );
         if (!isOffsetWithinBounds("startedOffsetSec", startedSec)) {
            throw new Error(
               "Start timing must be within 7 days before or after start."
            );
         }

         const endedSec =
            ended.direction === "at"
               ? 0
               : combineOffset(
                    ended.direction,
                    parseAmount(ended.amount),
                    ended.unit
                 );
         if (!isOffsetWithinBounds("endedOffsetSec", endedSec)) {
            throw new Error(
               "End timing must be within 7 days before or after the end."
            );
         }

         const leadHours = combineLeadHours(
            parseAmount(lead.amount),
            lead.unit
         );
         if (!isLeadHoursValid(leadHours)) {
            throw new Error(
               "Reminder lead time must be between 1 hour and 7 days."
            );
         }

         const ok = await onSave({
            createdLeadSec: createdSec,
            startedOffsetSec: startedSec,
            endedOffsetSec: endedSec,
            enrollmentReminderLeadHours: leadHours,
         });
         if (ok) setDirty(false);
      } catch (saveError) {
         setError(
            saveError instanceof Error
               ? saveError.message
               : "Check the timing values and try again."
         );
      }
   };

   return (
      <div className="mt-5 max-w-4xl">
         <div className="rounded-2xl border border-border-default bg-surface-primary p-5 sm:p-7">
            <h2 className="font-display text-xl font-semibold tracking-tight text-text-primary">
               When messages send
            </h2>
            <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-text-muted">
               Choose how long to wait around each milestone. Leave a delay at
               zero to send immediately.
            </p>

            <div className="mt-4 divide-y divide-border-default">
               <TimingRow
                  title="Challenge created"
                  description="Posted when a host creates a new challenge."
               >
                  <span>Wait</span>
                  <Input
                     type="number"
                     min={0}
                     value={created.amount}
                     onChange={(event) => {
                        setCreated((current) => ({
                           ...current,
                           amount: event.target.value,
                        }));
                        markDirty();
                     }}
                     disabled={saving}
                     aria-label="Creation timing amount"
                     className="h-11 w-[84px] text-right tabular-nums"
                  />
                  <select
                     value={created.unit}
                     onChange={(event) => {
                        setCreated((current) => ({
                           ...current,
                           unit: event.target.value as OffsetUnit,
                        }));
                        markDirty();
                     }}
                     disabled={saving}
                     aria-label="Creation timing unit"
                     className={SELECT_CLASS}
                  >
                     {offsetUnitOptions(created.unit).map((option) => (
                        <option key={option.value} value={option.value}>
                           {option.label}
                        </option>
                     ))}
                  </select>
                  <select
                     value={created.direction === "before" ? "before" : "after"}
                     onChange={(event) => {
                        setCreated((current) => ({
                           ...current,
                           direction: event.target.value as OffsetDirection,
                        }));
                        markDirty();
                     }}
                     disabled={saving}
                     aria-label="Creation timing direction"
                     className={SELECT_CLASS}
                  >
                     <option value="after">after</option>
                     <option value="before">before</option>
                  </select>
                  <span>creation</span>
               </TimingRow>

               <TimingRow
                  title="Teams formed"
                  description="Posted when rosters and teams are finalized."
               >
                  <span className="text-text-secondary">
                     Sent as soon as rosters are finalized.
                  </span>
               </TimingRow>

               <TimingRow
                  title="Challenge starts"
                  description="Posted when the challenge starts."
               >
                  <select
                     value={started.direction}
                     onChange={(event) => {
                        setStarted((current) => ({
                           ...current,
                           direction: event.target.value as OffsetDirection,
                        }));
                        markDirty();
                     }}
                     disabled={saving}
                     aria-label="Start timing direction"
                     className={SELECT_CLASS}
                  >
                     <option value="at">At</option>
                     <option value="before">Before</option>
                     <option value="after">After</option>
                  </select>
                  <span>start</span>
                  {started.direction !== "at" ? (
                     <>
                        <span>by</span>
                        <Input
                           type="number"
                           min={0}
                           value={started.amount}
                           onChange={(event) => {
                              setStarted((current) => ({
                                 ...current,
                                 amount: event.target.value,
                              }));
                              markDirty();
                           }}
                           disabled={saving}
                           aria-label="Start timing amount"
                           className="h-11 w-[84px] text-right tabular-nums"
                        />
                        <select
                           value={started.unit}
                           onChange={(event) => {
                              setStarted((current) => ({
                                 ...current,
                                 unit: event.target.value as OffsetUnit,
                              }));
                              markDirty();
                           }}
                           disabled={saving}
                           aria-label="Start timing unit"
                           className={SELECT_CLASS}
                        >
                           {offsetUnitOptions(started.unit).map((option) => (
                              <option key={option.value} value={option.value}>
                                 {option.label}
                              </option>
                           ))}
                        </select>
                     </>
                  ) : null}
               </TimingRow>

               <TimingRow
                  title="Challenge ends"
                  description="Posted when the challenge end time is reached."
               >
                  <select
                     value={ended.direction}
                     onChange={(event) => {
                        setEnded((current) => ({
                           ...current,
                           direction: event.target.value as OffsetDirection,
                        }));
                        markDirty();
                     }}
                     disabled={saving}
                     aria-label="End timing direction"
                     className={SELECT_CLASS}
                  >
                     <option value="at">At</option>
                     <option value="before">Before</option>
                     <option value="after">After</option>
                  </select>
                  <span>end</span>
                  {ended.direction !== "at" ? (
                     <>
                        <span>by</span>
                        <Input
                           type="number"
                           min={0}
                           value={ended.amount}
                           onChange={(event) => {
                              setEnded((current) => ({
                                 ...current,
                                 amount: event.target.value,
                              }));
                              markDirty();
                           }}
                           disabled={saving}
                           aria-label="End timing amount"
                           className="h-11 w-[84px] text-right tabular-nums"
                        />
                        <select
                           value={ended.unit}
                           onChange={(event) => {
                              setEnded((current) => ({
                                 ...current,
                                 unit: event.target.value as OffsetUnit,
                              }));
                              markDirty();
                           }}
                           disabled={saving}
                           aria-label="End timing unit"
                           className={SELECT_CLASS}
                        >
                           {offsetUnitOptions(ended.unit).map((option) => (
                              <option key={option.value} value={option.value}>
                                 {option.label}
                              </option>
                           ))}
                        </select>
                     </>
                  ) : null}
               </TimingRow>

               <TimingRow
                  title="Enrollment reminder"
                  description="Only sent to people who haven't enrolled on HoldMeToIt yet."
               >
                  <span>Send</span>
                  <Input
                     type="number"
                     min={1}
                     value={lead.amount}
                     onChange={(event) => {
                        setLead((current) => ({
                           ...current,
                           amount: event.target.value,
                        }));
                        markDirty();
                     }}
                     disabled={saving}
                     aria-label="Reminder lead amount"
                     className="h-11 w-[84px] text-right tabular-nums"
                  />
                  <select
                     value={lead.unit}
                     onChange={(event) => {
                        setLead((current) => ({
                           ...current,
                           unit: event.target.value as LeadUnit,
                        }));
                        markDirty();
                     }}
                     disabled={saving}
                     aria-label="Reminder lead unit"
                     className={SELECT_CLASS}
                  >
                     <option value="hours">hours</option>
                     <option value="days">days</option>
                  </select>
                  <span>before start</span>
               </TimingRow>
            </div>

            {error ? (
               <p
                  role="alert"
                  className="mt-4 text-[13px] text-feedback-error-text"
               >
                  {error}
               </p>
            ) : null}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border-default pt-5">
               <p
                  aria-live="polite"
                  className={cn(
                     "text-[13px]",
                     dirty ? "text-text-brand" : "text-text-muted"
                  )}
               >
                  {dirty ? "Unsaved changes" : "All changes saved"}
               </p>
               <Button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={saving}
                  className="min-h-11 w-full sm:min-h-10 sm:w-auto"
               >
                  {saving ? "Saving…" : "Save timing"}
               </Button>
            </div>
         </div>
      </div>
   );
}

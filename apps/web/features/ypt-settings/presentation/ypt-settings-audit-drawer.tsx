"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Clock, History, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
   Sheet,
   SheetContent,
   SheetDescription,
   SheetHeader,
   SheetTitle,
} from "@/components/ui/sheet";
import { getYptSettingsAuditLogsAction } from "../api/ypt-settings.actions";
import {
   YPT_SETTING_FIELDS,
   type YptSettingsAuditLogEntry,
} from "../domain/ypt-settings.types";

interface YptSettingsAuditDrawerProps {
   isOpen: boolean;
   onClose: () => void;
}

const FIELD_LABELS: Record<string, string> = {
   ingestEnabled: "Ingest Enabled",
   yptGroupIds: "Polled Group IDs",
   pollIntervalSeconds: "Poll Interval (s)",
   maxCountedDailyStudySeconds: "Daily LB Limit (s)",
   maxDailyStudySeconds: "Full Daily Max Log Limit (s)",
   maxContinuousSessionSeconds: "Continuous Session Cap (s)",
   cronLogRetentionDays: "Cron Log Retention (d)",
   backupEnabled: "Backups Enabled",
   backupCatchUpEnabled: "Boot Catch-Up Backup",
   backupCatchUpDelaySeconds: "Catch-Up Boot Delay (s)",
   backupRetentionDays: "Backup Retention (d)",
   backupPrefix: "Backup Prefix",
   coinSecondsPerCoin: "Economy Coin Rate (s/coin)",
   minWeeklyTargetSeconds: "Min Weekly Target (s)",
   maxWeeklyTargetSeconds: "Max Weekly Target (s)",
   enrollmentReminderLeadHours: "Enrollment Reminder Lead (h)",
   soloMinWeeklyHours: "SOLOS Min Weekly Hours (h)",
};

function formatAuditValue(value: unknown): string {
   if (value === null || value === undefined) return "inherited";
   if (Array.isArray(value)) {
      return value.length === 0 ? "[]" : value.join(", ");
   }
   if (typeof value === "boolean") return value ? "true" : "false";
   return String(value);
}

function getChangedFields(log: YptSettingsAuditLogEntry): Array<{
   field: string;
   label: string;
   before: string;
   after: string;
}> {
   if (log.actionType === "YPT_GROUP_JOINED") {
      return [];
   }

   const prev = log.previousValue ?? {};
   const next = log.newValue ?? {};
   const diffs: Array<{
      field: string;
      label: string;
      before: string;
      after: string;
   }> = [];

   for (const field of YPT_SETTING_FIELDS) {
      const beforeRaw = prev[field] ?? null;
      const afterRaw = next[field] ?? null;
      if (JSON.stringify(beforeRaw) !== JSON.stringify(afterRaw)) {
         diffs.push({
            field,
            label: FIELD_LABELS[field] ?? field,
            before: formatAuditValue(beforeRaw),
            after: formatAuditValue(afterRaw),
         });
      }
   }

   return diffs;
}

/** Renders the right-hand audit log sidebar for Platform Settings changes. */
export function YptSettingsAuditDrawer({
   isOpen,
   onClose,
}: YptSettingsAuditDrawerProps) {
   const [logs, setLogs] = useState<YptSettingsAuditLogEntry[]>([]);
   const [isLoading, setIsLoading] = useState(false);
   const [error, setError] = useState<string | null>(null);

   const loadLogs = useCallback(async () => {
      setIsLoading(true);
      setError(null);
      const res = await getYptSettingsAuditLogsAction(50);
      if (res.ok) {
         setLogs(res.data);
      } else {
         setError(res.message);
      }
      setIsLoading(false);
   }, []);

   useEffect(() => {
      if (!isOpen) return;
      void loadLogs();
   }, [isOpen, loadLogs]);

   return (
      <Sheet
         open={isOpen}
         onOpenChange={(open) => {
            if (!open) onClose();
         }}
      >
         <SheetContent
            side="right"
            className="w-full max-w-md border-l border-border-strong bg-surface-primary p-6 flex flex-col"
         >
            <SheetHeader className="border-b border-border-default pb-4">
               <div className="flex items-center gap-2.5">
                  <History className="h-5 w-5 text-text-secondary" />
                  <div>
                     <SheetTitle className="font-display tracking-tight text-text-primary">
                        Platform Settings Audit Trail
                     </SheetTitle>
                     <SheetDescription className="text-text-tertiary">
                        All configuration edits and YPT group actions.
                     </SheetDescription>
                  </div>
               </div>
            </SheetHeader>

            <div className="mt-4 flex-1 space-y-3 overflow-y-auto pr-1">
               {isLoading ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-text-tertiary">
                     <Loader2 className="h-4 w-4 animate-spin" />
                     <span>Loading audit logs...</span>
                  </div>
               ) : error ? (
                  <div
                     role="alert"
                     className="flex items-start gap-2 rounded-xl border border-feedback-error/30 bg-feedback-error/10 p-4 text-xs text-feedback-error-text"
                  >
                     <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                     <div className="space-y-2">
                        <p>{error}</p>
                        <Button
                           type="button"
                           variant="outline"
                           size="sm"
                           onClick={() => void loadLogs()}
                        >
                           Retry
                        </Button>
                     </div>
                  </div>
               ) : logs.length === 0 ? (
                  <div className="py-12 text-center text-xs text-text-tertiary">
                     No audit logs recorded for platform settings yet.
                  </div>
               ) : (
                  logs.map((log) => {
                     const actorName =
                        log.actorDisplayName ||
                        log.actorUsername ||
                        "Developer";
                     const diffs = getChangedFields(log);

                     return (
                        <div
                           key={log.id}
                           className="space-y-2.5 rounded-xl border border-border-default bg-surface-secondary/70 p-3.5"
                        >
                           <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                 <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-nested text-label font-semibold text-text-primary outline outline-1 outline-border-strong">
                                    {actorName[0]?.toUpperCase() || "D"}
                                 </div>
                                 <span className="truncate text-xs font-semibold text-text-primary">
                                    {actorName}
                                 </span>
                              </div>

                              <span className="flex shrink-0 items-center gap-1 text-label text-text-tertiary">
                                 <Clock className="h-3 w-3" />
                                 {new Date(log.createdAt).toLocaleString()}
                              </span>
                           </div>

                           <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded border border-border-strong bg-surface-elevated px-1.5 py-0.5 text-caption font-bold uppercase tracking-wider text-text-secondary">
                                 {log.actionType}
                              </span>
                           </div>

                           {log.auditReason ? (
                              <p className="text-meta text-text-secondary">
                                 {log.auditReason}
                              </p>
                           ) : null}

                           {diffs.length > 0 ? (
                              <div className="space-y-1.5 border-t border-border-subtle pt-2">
                                 {diffs.map((diff) => (
                                    <div
                                       key={diff.field}
                                       className="text-meta leading-relaxed"
                                    >
                                       <span className="font-semibold text-text-primary">
                                          {diff.label}:
                                       </span>{" "}
                                       <span className="font-mono text-text-tertiary">
                                          {diff.before}
                                       </span>{" "}
                                       <span className="text-text-tertiary">
                                          →
                                       </span>{" "}
                                       <span className="font-mono text-feedback-success-text">
                                          {diff.after}
                                       </span>
                                    </div>
                                 ))}
                              </div>
                           ) : null}
                        </div>
                     );
                  })
               )}
            </div>

            <div className="mt-4 flex justify-end border-t border-border-default pt-3">
               <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onClose}
               >
                  Close
               </Button>
            </div>
         </SheetContent>
      </Sheet>
   );
}

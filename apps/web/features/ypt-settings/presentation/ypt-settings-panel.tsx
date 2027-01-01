"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
   AlertTriangle,
   BookOpen,
   Clock,
   Coins,
   Database,
   History,
   Info,
   Loader2,
   RefreshCw,
   RotateCcw,
   Save,
   Sliders,
} from "lucide-react";
import { toast } from "sonner";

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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
   Tooltip,
   TooltipContent,
   TooltipProvider,
   TooltipTrigger,
} from "@/components/ui/tooltip";
import {
   getYptSettingsAction,
   resetAllYptSettingsAction,
   resetYptSettingsFieldAction,
   updateYptSettingsAction,
} from "../api/ypt-settings.actions";
import { buildDirtyYptSettingsPatch } from "../domain/ypt-settings.domain";
import {
   YPT_SETTING_FIELDS,
   type EffectiveYptSettings,
   type SettingSource,
   type YptSettingField,
   type YptSettingsViewModel,
} from "../domain/ypt-settings.types";
import { YptSettingsAuditDrawer } from "./ypt-settings-audit-drawer";

function formatClockBrief(totalSeconds: number): string {
   const safe = Math.max(0, Math.floor(totalSeconds));
   const hours = Math.floor(safe / 3600);
   const minutes = Math.floor((safe % 3600) / 60);
   const seconds = safe % 60;
   return [hours, minutes, seconds]
      .map((v) => String(v).padStart(2, "0"))
      .join(":");
}

// The admin field edits an absolute instant in UTC. datetime-local has no
// timezone marker, so a naive value is interpreted as UTC on the way back in.
function isoToUtcLocalInput(iso: string | null | undefined): string {
   if (!iso) return "";
   const ms = Date.parse(iso);
   return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 16) : "";
}

function utcLocalInputToIso(value: string): string | null {
   const trimmed = value.trim();
   if (!trimmed) return null;
   const withZone = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(trimmed)
      ? trimmed
      : trimmed.length === 16
        ? `${trimmed}:00.000Z`
        : `${trimmed}.000Z`;
   const ms = Date.parse(withZone);
   return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function SettingTooltip({ text }: { text: string }) {
   return (
      <Tooltip>
         <TooltipTrigger asChild>
            <button
               type="button"
               aria-label="Setting documentation"
               className="inline-flex h-4 w-4 items-center justify-center rounded-full text-text-tertiary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
            >
               <Info className="h-3.5 w-3.5" />
            </button>
         </TooltipTrigger>
         <TooltipContent className="max-w-xs text-xs leading-relaxed">
            {text}
         </TooltipContent>
      </Tooltip>
   );
}

function FieldHeader({
   label,
   source,
   tooltip,
   onReset,
   resetting,
}: {
   label: string;
   source: SettingSource;
   tooltip?: string;
   onReset?: () => void;
   resetting?: boolean;
}) {
   return (
      <div className="flex flex-wrap items-center justify-between gap-2">
         <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-text-primary">
               {label}
            </span>
            {tooltip ? <SettingTooltip text={tooltip} /> : null}
         </div>
         {source === "DB_OVERRIDE" && onReset ? (
            <button
               type="button"
               onClick={onReset}
               disabled={resetting}
               className="inline-flex items-center gap-1 text-meta font-medium text-text-tertiary hover:text-text-primary disabled:opacity-50"
            >
               <RotateCcw className="h-3 w-3" />
               Reset
            </button>
         ) : null}
      </div>
   );
}

function SettingsSkeleton() {
   return (
      <div className="space-y-4" data-testid="ypt-settings-skeleton">
         {Array.from({ length: 4 }).map((_, index) => (
            <div
               key={index}
               className="h-36 animate-pulse rounded-2xl border border-border-default bg-surface-primary"
            />
         ))}
      </div>
   );
}

export function YptSettingsPanel() {
   const [viewModel, setViewModel] = useState<YptSettingsViewModel | null>(
      null
   );
   const [draft, setDraft] = useState<EffectiveYptSettings | null>(null);
   const [isLoading, setIsLoading] = useState(true);
   const [isSaving, setIsSaving] = useState(false);
   const [resettingField, setResettingField] = useState<YptSettingField | null>(
      null
   );
   const [isResetAllOpen, setIsResetAllOpen] = useState(false);
   const [isResettingAll, setIsResettingAll] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [isAuditOpen, setIsAuditOpen] = useState(false);

   const loadSettings = useCallback(async () => {
      setIsLoading(true);
      setError(null);
      const res = await getYptSettingsAction();
      if (res.ok) {
         setViewModel(res.data);
         setDraft(res.data.effective);
      } else {
         setError(res.message);
      }
      setIsLoading(false);
   }, []);

   useEffect(() => {
      void loadSettings();
   }, [loadSettings]);

   const limitValidationError = useMemo(() => {
      if (!draft) return null;
      if (draft.maxCountedDailyStudySeconds > draft.maxDailyStudySeconds) {
         return "Daily leaderboard limit cannot exceed the full daily max log limit.";
      }
      return null;
   }, [draft]);

   const targetValidationError = useMemo(() => {
      if (!draft) return null;
      if (draft.minWeeklyTargetSeconds > draft.maxWeeklyTargetSeconds) {
         return "Minimum weekly target cannot exceed maximum weekly target.";
      }
      return null;
   }, [draft]);

   const dirtyPatch = useMemo(() => {
      if (!viewModel || !draft) return {};
      return buildDirtyYptSettingsPatch(viewModel.effective, draft);
   }, [viewModel, draft]);

   const isDirty = Object.keys(dirtyPatch).length > 0;

   const hasAnyOverride = useMemo(() => {
      if (!viewModel) return false;
      return YPT_SETTING_FIELDS.some(
         (field) => viewModel.overrides[field] !== null
      );
   }, [viewModel]);

   const handleSave = async () => {
      if (!draft || !viewModel) return;
      if (limitValidationError) {
         toast.error(limitValidationError);
         return;
      }
      if (targetValidationError) {
         toast.error(targetValidationError);
         return;
      }

      const patch = buildDirtyYptSettingsPatch(viewModel.effective, draft);
      if (Object.keys(patch).length === 0) {
         return;
      }

      setIsSaving(true);
      const res = await updateYptSettingsAction(patch);

      if (res.ok) {
         setViewModel(res.data);
         setDraft(res.data.effective);
         toast.success("Platform settings saved to database.");
      } else {
         toast.error(res.message);
      }
      setIsSaving(false);
   };

   const handleResetAll = async () => {
      setIsResettingAll(true);
      const res = await resetAllYptSettingsAction();
      if (res.ok) {
         setViewModel(res.data);
         setDraft(res.data.effective);
         setIsResetAllOpen(false);
         toast.success("All platform settings reset to defaults.");
      } else {
         toast.error(res.message);
      }
      setIsResettingAll(false);
   };

   const handleResetField = async (field: YptSettingField) => {
      setResettingField(field);
      const res = await resetYptSettingsFieldAction({ field });
      if (res.ok) {
         setViewModel(res.data);
         setDraft(res.data.effective);
         toast.success(`Reset ${field} to inherited fallback.`);
      } else {
         toast.error(res.message);
      }
      setResettingField(null);
   };

   if (isLoading) {
      return <SettingsSkeleton />;
   }

   if (error || !viewModel || !draft) {
      return (
         <div
            role="alert"
            className="flex items-start gap-3 rounded-2xl border border-feedback-error/30 bg-feedback-error/10 p-5 text-xs text-feedback-error-text"
         >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-2">
               <p>{error || "Unable to load YPT settings."}</p>
               <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void loadSettings()}
               >
                  Retry
               </Button>
            </div>
         </div>
      );
   }

   return (
      <TooltipProvider delayDuration={150}>
         <div className="space-y-6">
            {/* Header */}
            <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
               <div>
                  <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-text-primary">
                     <Sliders className="h-4 w-4 text-text-secondary" />
                     Platform Settings
                  </h2>
               </div>
               <div className="flex flex-wrap items-center gap-2">
                  <Button
                     variant="outline"
                     size="sm"
                     onClick={() => void loadSettings()}
                     disabled={isSaving || isResettingAll}
                  >
                     <RefreshCw className="h-3.5 w-3.5" />
                     Reload
                  </Button>
                  <Button
                     type="button"
                     variant="outline"
                     size="sm"
                     onClick={() => setIsResetAllOpen(true)}
                     disabled={!hasAnyOverride || isSaving || isResettingAll}
                  >
                     <RotateCcw className="h-3.5 w-3.5" />
                     Reset All
                  </Button>
                  <Button
                     size="sm"
                     onClick={() => void handleSave()}
                     disabled={
                        isSaving ||
                        isResettingAll ||
                        !isDirty ||
                        Boolean(limitValidationError || targetValidationError)
                     }
                     className="bg-white text-black hover:bg-neutral-200 font-semibold"
                  >
                     {isSaving ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                     ) : (
                        <Save className="h-3.5 w-3.5" />
                     )}
                     Save Changes
                  </Button>
               </div>
            </header>

            <div className="flex flex-wrap items-center gap-2">
               <button
                  type="button"
                  onClick={() => setIsAuditOpen(true)}
                  className="inline-flex items-center gap-1.5 text-meta text-text-tertiary underline-offset-4 transition-colors hover:text-text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus rounded"
               >
                  <History className="h-3.5 w-3.5" />
                  {viewModel.updatedAt ? (
                     <span>
                        Last saved{" "}
                        {new Date(viewModel.updatedAt).toLocaleString()}
                        {viewModel.updatedBy
                           ? ` by ${viewModel.updatedBy.displayName || viewModel.updatedBy.username || viewModel.updatedBy.id}`
                           : ""}
                        .
                     </span>
                  ) : (
                     <span>View audit logs</span>
                  )}
               </button>
            </div>

            {/* 1. Ingest & Polling */}
            <section className="space-y-4 rounded-2xl border border-border-default bg-surface-primary p-5 shadow-xl">
               <div className="flex items-center gap-2.5">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-surface-nested text-text-secondary">
                     <Clock className="h-3.5 w-3.5" />
                  </div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                     Ingest & Polling
                  </h3>
               </div>

               <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="Enable YPT Ingest Loop"
                        source={viewModel.sources.ingestEnabled}
                        tooltip="Pauses or resumes automated study-log ingestion in ypt-bot without stopping backups or health checks."
                        onReset={() => void handleResetField("ingestEnabled")}
                        resetting={resettingField === "ingestEnabled"}
                     />
                     <div className="flex items-center justify-between pt-1">
                        <span className="text-xs text-text-secondary">
                           {draft.ingestEnabled
                              ? "Active (polling YPT groups)"
                              : "Paused (ticks skipped)"}
                        </span>
                        <Switch
                           aria-label="Enable YPT Ingest Loop"
                           checked={draft.ingestEnabled}
                           className="data-[state=checked]:bg-feedback-success"
                           onCheckedChange={(checked) =>
                              setDraft({ ...draft, ingestEnabled: checked })
                           }
                        />
                     </div>
                  </div>

                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="Poll Interval (seconds)"
                        source={viewModel.sources.pollIntervalSeconds}
                        tooltip="Delay between ingestion ticks in ypt-bot (minimum 5s). Changes take effect on the next scheduled tick."
                        onReset={() =>
                           void handleResetField("pollIntervalSeconds")
                        }
                        resetting={resettingField === "pollIntervalSeconds"}
                     />
                     <Input
                        type="number"
                        min={5}
                        max={86400}
                        aria-label="Poll Interval (seconds)"
                        value={draft.pollIntervalSeconds}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              pollIntervalSeconds:
                                 parseInt(e.target.value, 10) || 5,
                           })
                        }
                     />
                  </div>
               </div>
            </section>

            {/* 2. Study Limits (with clear separators + tooltips + docs) */}
            <section className="space-y-4 rounded-2xl border border-border-default bg-surface-primary p-5 shadow-xl">
               <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                     <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-surface-nested text-text-secondary">
                        <BookOpen className="h-3.5 w-3.5" />
                     </div>
                     <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                        Daily & Session Study Limits
                     </h3>
                  </div>
                  <span className="text-meta text-text-tertiary">
                     Values in seconds
                  </span>
               </div>

               {/* Tier 1: Daily Leaderboard Showing / Scoring Limit (14h default) */}
               <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                  <FieldHeader
                     label="Daily Leaderboard & Scoring Limit"
                     source={viewModel.sources.maxCountedDailyStudySeconds}
                     tooltip="Maximum study duration per day counted toward challenge leaderboards, catch-up deficits, lock accountability, and coin rewards (default 14h / 50,400s). Raw logs above this limit stay preserved."
                     onReset={() =>
                        void handleResetField("maxCountedDailyStudySeconds")
                     }
                     resetting={
                        resettingField === "maxCountedDailyStudySeconds"
                     }
                  />
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                     <Input
                        type="number"
                        min={3600}
                        max={86400}
                        aria-label="Daily Leaderboard & Scoring Limit (seconds)"
                        value={draft.maxCountedDailyStudySeconds}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              maxCountedDailyStudySeconds:
                                 parseInt(e.target.value, 10) || 0,
                           })
                        }
                        className="sm:max-w-48"
                     />
                     <span className="text-xs font-mono text-text-secondary">
                        = {formatClockBrief(draft.maxCountedDailyStudySeconds)}{" "}
                        ({(draft.maxCountedDailyStudySeconds / 3600).toFixed(2)}
                        h)
                     </span>
                  </div>
                  <p className="text-meta leading-relaxed text-text-tertiary">
                     Controls what appears as counted hours on daily/overall
                     leaderboards, deficit pace, and coin rewards (currently{" "}
                     <strong className="text-text-secondary">14:00:00</strong>{" "}
                     default). Must be ≤ Full Daily Max Log Limit.
                  </p>
               </div>

               <Separator className="my-2 bg-border-strong/60" />

               {/* Tier 2: Full Daily Max Log Limit (20h default) */}
               <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                  <FieldHeader
                     label="Full Daily Max Log Limit (maxDailyStudySeconds)"
                     source={viewModel.sources.maxDailyStudySeconds}
                     tooltip="Hard upper bound on raw daily study duration accepted by ypt-bot ingestion, YPT sync, and manual/admin daily logs (default 20h / 72,000s). Hours between the leaderboard limit and this cap are stored in history without counting for extra leaderboard points."
                     onReset={() =>
                        void handleResetField("maxDailyStudySeconds")
                     }
                     resetting={resettingField === "maxDailyStudySeconds"}
                  />
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                     <Input
                        type="number"
                        min={3600}
                        max={86400}
                        aria-label="Full Daily Max Log Limit (seconds)"
                        value={draft.maxDailyStudySeconds}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              maxDailyStudySeconds:
                                 parseInt(e.target.value, 10) || 0,
                           })
                        }
                        className="sm:max-w-48"
                     />
                     <span className="text-xs font-mono text-text-secondary">
                        = {formatClockBrief(draft.maxDailyStudySeconds)} (
                        {(draft.maxDailyStudySeconds / 3600).toFixed(2)}h)
                     </span>
                  </div>
                  <p className="text-meta leading-relaxed text-text-tertiary">
                     Hard ceiling for raw stored study logs per day in both
                     ypt-bot and web forms (currently{" "}
                     <strong className="text-text-secondary">20:00:00</strong>{" "}
                     default).
                  </p>
               </div>

               {limitValidationError ? (
                  <p
                     role="alert"
                     className="rounded-xl border border-feedback-error/30 bg-feedback-error/10 px-3 py-2 text-xs text-feedback-error-text"
                  >
                     {limitValidationError}
                  </p>
               ) : null}

               <Separator className="my-2 bg-border-strong/60" />

               {/* Tier 3: Continuous Session Cap (4h default) */}
               <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                  <FieldHeader
                     label="Continuous Live Session Cap (maxContinuousSessionSeconds)"
                     source={viewModel.sources.maxContinuousSessionSeconds}
                     tooltip="Caps the elapsed duration of a single uninterrupted live YPT timer session in ypt-bot (default 4h / 14,400s) so forgotten timers do not inflate live study totals."
                     onReset={() =>
                        void handleResetField("maxContinuousSessionSeconds")
                     }
                     resetting={
                        resettingField === "maxContinuousSessionSeconds"
                     }
                  />
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                     <Input
                        type="number"
                        min={60}
                        max={86400}
                        aria-label="Continuous Live Session Cap (seconds)"
                        value={draft.maxContinuousSessionSeconds}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              maxContinuousSessionSeconds:
                                 parseInt(e.target.value, 10) || 0,
                           })
                        }
                        className="sm:max-w-48"
                     />
                     <span className="text-xs font-mono text-text-secondary">
                        = {formatClockBrief(draft.maxContinuousSessionSeconds)}{" "}
                        ({(draft.maxContinuousSessionSeconds / 3600).toFixed(2)}
                        h)
                     </span>
                  </div>
                  <p className="text-meta leading-relaxed text-text-tertiary">
                     Applies per live active YPT session before summing with
                     already-recorded daily time in ypt-bot (currently{" "}
                     <strong className="text-text-secondary">04:00:00</strong>{" "}
                     default).
                  </p>
               </div>
            </section>

            {/* 2b. Economy & Weekly Target Bounds */}
            <section className="space-y-4 rounded-2xl border border-border-default bg-surface-primary p-5 shadow-xl">
               <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                     <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-surface-nested text-text-secondary">
                        <Coins className="h-3.5 w-3.5" />
                     </div>
                     <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                        Economy & Weekly Targets
                     </h3>
                  </div>
                  <span className="text-meta text-text-tertiary">
                     Values in seconds
                  </span>
               </div>

               <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                  <FieldHeader
                     label="Economy Coin Rate (seconds per coin)"
                     source={viewModel.sources.coinSecondsPerCoin}
                     tooltip="Eligible study seconds required to mint 1 whole coin across daily logging rewards and wallet projections (default 36s per coin = 100 coins/hour)."
                     onReset={() => void handleResetField("coinSecondsPerCoin")}
                     resetting={resettingField === "coinSecondsPerCoin"}
                  />
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                     <Input
                        type="number"
                        min={1}
                        max={3600}
                        aria-label="Economy Coin Rate (seconds per coin)"
                        value={draft.coinSecondsPerCoin}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              coinSecondsPerCoin:
                                 parseInt(e.target.value, 10) || 1,
                           })
                        }
                        className="sm:max-w-48"
                     />
                     <span className="text-xs font-mono text-text-secondary">
                        ={" "}
                        {(3600 / Math.max(1, draft.coinSecondsPerCoin)).toFixed(
                           1
                        )}{" "}
                        coins / hour
                     </span>
                  </div>
               </div>

               <Separator className="my-2 bg-border-strong/60" />

               <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="Minimum Weekly Target (seconds)"
                        source={viewModel.sources.minWeeklyTargetSeconds}
                        tooltip="Lowest allowed participant weekly target commitment when enrolling or via admin target overrides (default 3,600s / 1h)."
                        onReset={() =>
                           void handleResetField("minWeeklyTargetSeconds")
                        }
                        resetting={resettingField === "minWeeklyTargetSeconds"}
                     />
                     <Input
                        type="number"
                        min={60}
                        max={604800}
                        aria-label="Minimum Weekly Target (seconds)"
                        value={draft.minWeeklyTargetSeconds}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              minWeeklyTargetSeconds:
                                 parseInt(e.target.value, 10) || 0,
                           })
                        }
                     />
                     <span className="block text-meta font-mono text-text-tertiary">
                        = {formatClockBrief(draft.minWeeklyTargetSeconds)} (
                        {(draft.minWeeklyTargetSeconds / 3600).toFixed(1)}h)
                     </span>
                  </div>

                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="Maximum Weekly Target (seconds)"
                        source={viewModel.sources.maxWeeklyTargetSeconds}
                        tooltip="Highest allowed participant weekly target commitment when enrolling or via admin target overrides (default 378,000s / 105h)."
                        onReset={() =>
                           void handleResetField("maxWeeklyTargetSeconds")
                        }
                        resetting={resettingField === "maxWeeklyTargetSeconds"}
                     />
                     <Input
                        type="number"
                        min={3600}
                        max={604800}
                        aria-label="Maximum Weekly Target (seconds)"
                        value={draft.maxWeeklyTargetSeconds}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              maxWeeklyTargetSeconds:
                                 parseInt(e.target.value, 10) || 0,
                           })
                        }
                     />
                     <span className="block text-meta font-mono text-text-tertiary">
                        = {formatClockBrief(draft.maxWeeklyTargetSeconds)} (
                        {(draft.maxWeeklyTargetSeconds / 3600).toFixed(1)}h)
                     </span>
                  </div>
               </div>

               {targetValidationError ? (
                  <p
                     role="alert"
                     className="rounded-xl border border-feedback-error/30 bg-feedback-error/10 px-3 py-2 text-xs text-feedback-error-text"
                  >
                     {targetValidationError}
                  </p>
               ) : null}

               <Separator className="my-2 bg-border-strong/60" />

               <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="Missing Enrollment Reminder Lead (hours)"
                        source={viewModel.sources.enrollmentReminderLeadHours}
                        tooltip="How many hours before challenge start the missing-enrollment reminder announcement is enqueued (default 12h)."
                        onReset={() =>
                           void handleResetField("enrollmentReminderLeadHours")
                        }
                        resetting={
                           resettingField === "enrollmentReminderLeadHours"
                        }
                     />
                     <Input
                        type="number"
                        min={1}
                        max={168}
                        aria-label="Missing Enrollment Reminder Lead (hours)"
                        value={draft.enrollmentReminderLeadHours}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              enrollmentReminderLeadHours:
                                 parseInt(e.target.value, 10) || 1,
                           })
                        }
                     />
                     <span className="block text-meta font-mono text-text-tertiary">
                        fires {draft.enrollmentReminderLeadHours}h before start
                     </span>
                  </div>

                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="SOLOS Minimum Weekly Hours"
                        source={viewModel.sources.soloMinWeeklyHours}
                        tooltip="Value injected into the {minWeeklyHours} / {MIN_WEEKLY_HRS} placeholder for SOLOS announcements (empty for other formats; default 21h)."
                        onReset={() =>
                           void handleResetField("soloMinWeeklyHours")
                        }
                        resetting={resettingField === "soloMinWeeklyHours"}
                     />
                     <Input
                        type="number"
                        min={0}
                        max={168}
                        aria-label="SOLOS Minimum Weekly Hours"
                        value={draft.soloMinWeeklyHours}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              soloMinWeeklyHours:
                                 parseInt(e.target.value, 10) || 0,
                           })
                        }
                     />
                     <span className="block text-meta font-mono text-text-tertiary">
                        = {draft.soloMinWeeklyHours}h for SOLOS messages
                     </span>
                  </div>
               </div>

               <Separator className="my-2 bg-border-strong/60" />

               <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                  <FieldHeader
                     label="Cap Challenge Hours at Weekly Target"
                     source={viewModel.sources.capChallengeHoursAtTarget}
                     tooltip="When enabled, each participant's counted challenge hours on the leaderboard, team totals, and lock results are capped at their declared weekly target (showing max/max instead of max+x/max). Raw daily logs stay preserved."
                     onReset={() =>
                        void handleResetField("capChallengeHoursAtTarget")
                     }
                     resetting={resettingField === "capChallengeHoursAtTarget"}
                  />
                  <div className="flex items-center justify-between gap-4 pt-1">
                     <span className="text-xs text-text-secondary">
                        {draft.capChallengeHoursAtTarget
                           ? "Capped at weekly target (shows max / max)"
                           : "Uncapped above weekly target (shows max+x / max)"}
                     </span>
                     <Switch
                        aria-label="Cap Challenge Hours at Weekly Target"
                        checked={draft.capChallengeHoursAtTarget}
                        className="data-[state=checked]:bg-feedback-success"
                        onCheckedChange={(checked) =>
                           setDraft({
                              ...draft,
                              capChallengeHoursAtTarget: checked,
                           })
                        }
                     />
                  </div>
               </div>
            </section>

            {/* 3. Retention & Database Backups */}
            <section className="space-y-4 rounded-2xl border border-border-default bg-surface-primary p-5 shadow-xl">
               <div className="flex items-center gap-2.5">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-surface-nested text-text-secondary">
                     <Database className="h-3.5 w-3.5" />
                  </div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                     Retention & Database Backups
                  </h3>
               </div>

               <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="Cron Log Retention (days)"
                        source={viewModel.sources.cronLogRetentionDays}
                        onReset={() =>
                           void handleResetField("cronLogRetentionDays")
                        }
                        resetting={resettingField === "cronLogRetentionDays"}
                     />
                     <Input
                        type="number"
                        min={1}
                        max={3650}
                        aria-label="Cron Log Retention (days)"
                        value={draft.cronLogRetentionDays}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              cronLogRetentionDays:
                                 parseInt(e.target.value, 10) || 1,
                           })
                        }
                     />
                  </div>

                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="Backup Storage Prefix"
                        source={viewModel.sources.backupPrefix}
                        onReset={() => void handleResetField("backupPrefix")}
                        resetting={resettingField === "backupPrefix"}
                     />
                     <Input
                        aria-label="Backup Storage Prefix"
                        value={draft.backupPrefix}
                        onChange={(e) =>
                           setDraft({ ...draft, backupPrefix: e.target.value })
                        }
                     />
                  </div>

                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="Nightly Database Backups"
                        source={viewModel.sources.backupEnabled}
                        onReset={() => void handleResetField("backupEnabled")}
                        resetting={resettingField === "backupEnabled"}
                     />
                     <div className="flex items-center justify-between pt-1">
                        <span className="text-xs text-text-secondary">
                           {draft.backupEnabled
                              ? "Enabled (00:00 UTC)"
                              : "Disabled"}
                        </span>
                        <Switch
                           aria-label="Nightly Database Backups"
                           checked={draft.backupEnabled}
                           className="data-[state=checked]:bg-feedback-success"
                           onCheckedChange={(checked) =>
                              setDraft({ ...draft, backupEnabled: checked })
                           }
                        />
                     </div>
                  </div>

                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="Boot Catch-Up Backup"
                        source={viewModel.sources.backupCatchUpEnabled}
                        onReset={() =>
                           void handleResetField("backupCatchUpEnabled")
                        }
                        resetting={resettingField === "backupCatchUpEnabled"}
                     />
                     <div className="flex items-center justify-between pt-1">
                        <span className="text-xs text-text-secondary">
                           {draft.backupCatchUpEnabled
                              ? "Runs on boot if >= 24h old"
                              : "Disabled"}
                        </span>
                        <Switch
                           aria-label="Boot Catch-Up Backup"
                           checked={draft.backupCatchUpEnabled}
                           className="data-[state=checked]:bg-feedback-success"
                           onCheckedChange={(checked) =>
                              setDraft({
                                 ...draft,
                                 backupCatchUpEnabled: checked,
                              })
                           }
                        />
                     </div>
                  </div>

                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="Catch-Up Boot Delay (seconds)"
                        source={viewModel.sources.backupCatchUpDelaySeconds}
                        onReset={() =>
                           void handleResetField("backupCatchUpDelaySeconds")
                        }
                        resetting={
                           resettingField === "backupCatchUpDelaySeconds"
                        }
                     />
                     <Input
                        type="number"
                        min={0}
                        max={3600}
                        aria-label="Catch-Up Boot Delay (seconds)"
                        value={draft.backupCatchUpDelaySeconds}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              backupCatchUpDelaySeconds:
                                 parseInt(e.target.value, 10) || 0,
                           })
                        }
                     />
                  </div>

                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="Backup Dump Retention (days)"
                        source={viewModel.sources.backupRetentionDays}
                        onReset={() =>
                           void handleResetField("backupRetentionDays")
                        }
                        resetting={resettingField === "backupRetentionDays"}
                     />
                     <Input
                        type="number"
                        min={1}
                        max={3650}
                        aria-label="Backup Dump Retention (days)"
                        value={draft.backupRetentionDays}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              backupRetentionDays:
                                 parseInt(e.target.value, 10) || 1,
                           })
                        }
                     />
                  </div>
               </div>
            </section>

            {/* Yearly Wrapped disclosure override */}
            <section className="space-y-4 rounded-2xl border border-border-default bg-surface-primary p-5 shadow-xl">
               <div className="flex items-center gap-2.5">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-surface-nested text-text-secondary">
                     <Clock className="h-3.5 w-3.5" />
                  </div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                     Yearly Wrapped
                  </h3>
               </div>

               <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                     <FieldHeader
                        label="Wrapped Disclosure time"
                        source={viewModel.sources.wrappedDisclosureAt}
                        tooltip="Overrides when the yearly Wrapped unlocks for participants. Leave empty to use the edition's built-in release time (2026-12-24 00:00 UTC). This does not edit the published edition or its evidence digest. The yearly_wrapped feature flag and publication state still apply."
                        onReset={() =>
                           void handleResetField("wrappedDisclosureAt")
                        }
                        resetting={resettingField === "wrappedDisclosureAt"}
                     />
                     <Input
                        type="datetime-local"
                        aria-label="Wrapped Disclosure time"
                        value={isoToUtcLocalInput(draft.wrappedDisclosureAt)}
                        onChange={(e) =>
                           setDraft({
                              ...draft,
                              wrappedDisclosureAt: utcLocalInputToIso(
                                 e.target.value
                              ),
                           })
                        }
                        className="sm:max-w-64"
                     />
                     <p className="text-meta text-text-tertiary">
                        {draft.wrappedDisclosureAt
                           ? `Saved instant: ${draft.wrappedDisclosureAt} (UTC).`
                           : "Using the edition's built-in release time (2026-12-24 00:00 UTC)."}
                     </p>
                  </div>
               </div>
            </section>
         </div>

         <YptSettingsAuditDrawer
            isOpen={isAuditOpen}
            onClose={() => setIsAuditOpen(false)}
         />

         <AlertDialog open={isResetAllOpen} onOpenChange={setIsResetAllOpen}>
            <AlertDialogContent>
               <AlertDialogHeader>
                  <AlertDialogTitle>
                     Reset all platform settings to defaults?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                     This will clear every DB override across ingestion, study
                     limits, economy rate, weekly target bounds, and backups so
                     all values inherit `.env` or code defaults. Scoreboard
                     caches will be refreshed immediately.
                  </AlertDialogDescription>
               </AlertDialogHeader>
               <AlertDialogFooter>
                  <AlertDialogCancel disabled={isResettingAll}>
                     Cancel
                  </AlertDialogCancel>
                  <AlertDialogAction
                     disabled={isResettingAll}
                     onClick={(e) => {
                        e.preventDefault();
                        void handleResetAll();
                     }}
                  >
                     {isResettingAll ? "Resetting..." : "Reset all to defaults"}
                  </AlertDialogAction>
               </AlertDialogFooter>
            </AlertDialogContent>
         </AlertDialog>
      </TooltipProvider>
   );
}

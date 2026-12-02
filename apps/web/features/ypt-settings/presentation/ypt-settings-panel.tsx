"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
   AlertTriangle,
   BookOpen,
   Check,
   Clock,
   Coins,
   Database,
   History,
   Info,
   Loader2,
   Plus,
   RefreshCw,
   RotateCcw,
   Save,
   Search,
   Sliders,
   Users,
   X,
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
   joinYptGroupAction,
   listJoinedYptGroupsAction,
   resetAllYptSettingsAction,
   resetYptSettingsFieldAction,
   searchYptGroupsAction,
   updateYptSettingsAction,
} from "../api/ypt-settings.actions";
import { buildDirtyYptSettingsPatch } from "../domain/ypt-settings.domain";
import {
   YPT_SETTING_FIELDS,
   type EffectiveYptSettings,
   type SettingSource,
   type YptJoinedGroupSummary,
   type YptSearchGroupSummary,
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

   // Group finder & joined groups state
   const [manualGroupId, setManualGroupId] = useState("");
   const [joinedGroups, setJoinedGroups] = useState<YptJoinedGroupSummary[]>(
      []
   );
   const [isLoadingJoined, setIsLoadingJoined] = useState(false);
   const [joinedError, setJoinedError] = useState<string | null>(null);

   const [searchQuery, setSearchQuery] = useState("");
   const [searchResults, setSearchResults] = useState<YptSearchGroupSummary[]>(
      []
   );
   const [hasSearched, setHasSearched] = useState(false);
   const [isSearching, setIsSearching] = useState(false);
   const [joiningGroupId, setJoiningGroupId] = useState<string | null>(null);
   const [groupPasswords, setGroupPasswords] = useState<Record<string, string>>(
      {}
   );
   const [groupAnswers, setGroupAnswers] = useState<Record<string, string>>({});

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

   const loadJoinedGroups = useCallback(async () => {
      setIsLoadingJoined(true);
      setJoinedError(null);
      const res = await listJoinedYptGroupsAction();
      if (res.ok) {
         setJoinedGroups(res.data);
      } else {
         setJoinedError(res.message);
      }
      setIsLoadingJoined(false);
   }, []);

   useEffect(() => {
      void loadSettings();
      void loadJoinedGroups();
   }, [loadSettings, loadJoinedGroups]);

   const joinedMap = useMemo(() => {
      return new Map(joinedGroups.map((g) => [g.id, g]));
   }, [joinedGroups]);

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

   const handleAddManualGroup = () => {
      if (!draft) return;
      const trimmed = manualGroupId.trim();
      if (!/^\d+$/.test(trimmed)) {
         toast.error("Group ID must be numeric.");
         return;
      }
      if (!draft.yptGroupIds.includes(trimmed)) {
         setDraft({
            ...draft,
            yptGroupIds: [...draft.yptGroupIds, trimmed],
         });
      }
      setManualGroupId("");
   };

   const handleTogglePolledGroup = (groupId: string) => {
      if (!draft) return;
      const exists = draft.yptGroupIds.includes(groupId);
      setDraft({
         ...draft,
         yptGroupIds: exists
            ? draft.yptGroupIds.filter((id) => id !== groupId)
            : [...draft.yptGroupIds, groupId],
      });
   };

   const handleSearchGroups = async (e: React.FormEvent) => {
      e.preventDefault();
      const q = searchQuery.trim();
      if (!q) return;

      setIsSearching(true);
      setHasSearched(true);
      const res = await searchYptGroupsAction({ query: q });
      if (res.ok) {
         setSearchResults(res.data);
      } else {
         toast.error(res.message);
      }
      setIsSearching(false);
   };

   const handleJoinGroup = async (
      groupId: string,
      options?: { isApproval?: boolean }
   ) => {
      setJoiningGroupId(groupId);
      const password = groupPasswords[groupId]?.trim() || undefined;
      const rawAnswers = groupAnswers[groupId]?.trim();
      const answers =
         options?.isApproval && rawAnswers
            ? rawAnswers
                 .split("\n")
                 .map((s) => s.trim())
                 .filter(Boolean)
            : undefined;

      const res = await joinYptGroupAction({
         groupId,
         password,
         answers,
         addToPolling: true,
      });

      if (res.ok) {
         if (res.data.settings) {
            setViewModel(res.data.settings);
            setDraft(res.data.settings.effective);
         }
         toast.success(
            res.data.mode === "APPLIED"
               ? `Application sent for group ${groupId}.`
               : `Joined group ${groupId} and added to polled list.`
         );
         await loadJoinedGroups();
         setSearchResults((prev) =>
            prev.map((item) =>
               item.id === groupId && res.data.mode === "JOINED"
                  ? { ...item, isJoined: true }
                  : item
            )
         );
      } else {
         toast.error(res.message);
      }
      setJoiningGroupId(null);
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

   const numericQueryCandidate = /^\d+$/.test(searchQuery.trim())
      ? searchQuery.trim()
      : null;
   const numericQueryMissingFromResults =
      numericQueryCandidate &&
      !searchResults.some((g) => g.id === numericQueryCandidate) &&
      !joinedMap.has(numericQueryCandidate);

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
                     onClick={() => {
                        void loadSettings();
                        void loadJoinedGroups();
                     }}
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
            </section>

            {/* 3. YPT Groups & Group Finder */}
            <section className="space-y-5 rounded-2xl border border-border-default bg-surface-primary p-5 shadow-xl">
               <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                     <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-surface-nested text-text-secondary">
                        <Users className="h-3.5 w-3.5" />
                     </div>
                     <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                        YPT Groups & Group Finder
                     </h3>
                  </div>
               </div>

               {/* Polled Groups */}
               <div className="space-y-3 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                  <FieldHeader
                     label="Polled YPT Group IDs"
                     source={viewModel.sources.yptGroupIds}
                     tooltip="Groups scraped by ypt-bot and read by the web roster. When overridden in DB, replaces YPT_GROUP_IDS in .env."
                     onReset={() => void handleResetField("yptGroupIds")}
                     resetting={resettingField === "yptGroupIds"}
                  />

                  <div className="flex flex-wrap gap-2">
                     {draft.yptGroupIds.length === 0 ? (
                        <span className="text-xs text-text-tertiary">
                           No specific groups pinned (web roster reads all
                           joined groups; ypt-bot skips ingest until at least 1
                           group ID is configured).
                        </span>
                     ) : (
                        draft.yptGroupIds.map((id) => {
                           const joined = joinedMap.get(id);
                           return (
                              <span
                                 key={id}
                                 className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-surface-secondary px-3 py-1 text-xs text-text-primary"
                              >
                                 <span className="font-mono">{id}</span>
                                 {joined ? (
                                    <span className="text-text-tertiary">
                                       · {joined.name}
                                    </span>
                                 ) : null}
                                 <button
                                    type="button"
                                    aria-label={`Remove group ${id}`}
                                    onClick={() => handleTogglePolledGroup(id)}
                                    className="ml-0.5 rounded-full p-0.5 text-text-tertiary hover:bg-surface-elevated hover:text-text-primary"
                                 >
                                    <X className="h-3 w-3" />
                                 </button>
                              </span>
                           );
                        })
                     )}
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                     <Input
                        placeholder="Add numeric YPT Group ID (e.g. 6814572)"
                        value={manualGroupId}
                        onChange={(e) => setManualGroupId(e.target.value)}
                        onKeyDown={(e) => {
                           if (e.key === "Enter") {
                              e.preventDefault();
                              handleAddManualGroup();
                           }
                        }}
                     />
                     <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleAddManualGroup}
                     >
                        <Plus className="h-3.5 w-3.5" />
                        Add ID
                     </Button>
                  </div>
               </div>

               {/* Joined Groups quick toggle */}
               <div className="space-y-3 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                     <span className="text-xs font-semibold text-text-primary">
                        Joined Groups (Service Account)
                     </span>
                     <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void loadJoinedGroups()}
                        disabled={isLoadingJoined}
                     >
                        {isLoadingJoined ? (
                           <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                           <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        Refresh
                     </Button>
                  </div>

                  {joinedError ? (
                     <p className="text-xs text-feedback-error-text">
                        {joinedError}
                     </p>
                  ) : isLoadingJoined ? (
                     <div className="h-16 animate-pulse rounded-xl bg-surface-secondary" />
                  ) : joinedGroups.length === 0 ? (
                     <p className="text-xs text-text-tertiary">
                        Service account has not joined any YPT groups yet. Use
                        the search tool below to join a group.
                     </p>
                  ) : (
                     <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {joinedGroups.map((group) => {
                           const isPolled = draft.yptGroupIds.includes(
                              group.id
                           );
                           return (
                              <button
                                 key={group.id}
                                 type="button"
                                 onClick={() =>
                                    handleTogglePolledGroup(group.id)
                                 }
                                 className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-left transition-colors ${
                                    isPolled
                                       ? "border-feedback-success/40 bg-feedback-success/10"
                                       : "border-border-default bg-surface-elevated/60 hover:bg-surface-elevated"
                                 }`}
                              >
                                 <div className="min-w-0">
                                    <p className="truncate text-xs font-semibold text-text-primary">
                                       {group.name}
                                    </p>
                                    <p className="text-meta font-mono text-text-tertiary">
                                       ID {group.id} · {group.memberCount}/
                                       {group.maxCapacity}
                                    </p>
                                 </div>
                                 <span
                                    className={`shrink-0 text-xs font-semibold ${
                                       isPolled
                                          ? "text-feedback-success-text"
                                          : "text-text-secondary"
                                    }`}
                                 >
                                    {isPolled ? (
                                       <span className="inline-flex items-center gap-1">
                                          <Check className="h-3.5 w-3.5" />
                                          Polled
                                       </span>
                                    ) : (
                                       "+ Poll"
                                    )}
                                 </span>
                              </button>
                           );
                        })}
                     </div>
                  )}
               </div>

               {/* Search & Join New Groups */}
               <div className="space-y-3 rounded-xl border border-border-subtle bg-surface-secondary/70 p-4">
                  <Label
                     htmlFor="ypt-group-search"
                     className="text-xs font-semibold text-text-primary"
                  >
                     Search & Join New YPT Groups (by name or ID)
                  </Label>
                  <form
                     onSubmit={(e) => void handleSearchGroups(e)}
                     className="flex flex-col gap-2 sm:flex-row"
                  >
                     <Input
                        id="ypt-group-search"
                        placeholder="Search by group name or numeric ID..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                     />
                     <Button
                        type="submit"
                        variant="outline"
                        size="sm"
                        disabled={isSearching || !searchQuery.trim()}
                     >
                        {isSearching ? (
                           <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                           <Search className="h-3.5 w-3.5" />
                        )}
                        Search
                     </Button>
                  </form>

                  {hasSearched &&
                  searchResults.length === 0 &&
                  !numericQueryMissingFromResults ? (
                     <p className="text-xs text-text-tertiary">
                        No matching groups found.
                     </p>
                  ) : null}

                  {numericQueryMissingFromResults ? (
                     <div className="flex flex-col gap-2 rounded-xl border border-border-default bg-surface-secondary p-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                           <p className="text-xs font-semibold text-text-primary">
                              Direct Join Group #{numericQueryCandidate}
                           </p>
                           <p className="text-meta text-text-tertiary">
                              Public search matches names; join directly by
                              numeric ID if unlisted or private.
                           </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                           <Input
                              type="password"
                              placeholder="PIN (if private)"
                              value={
                                 groupPasswords[numericQueryCandidate] ?? ""
                              }
                              onChange={(e) =>
                                 setGroupPasswords((prev) => ({
                                    ...prev,
                                    [numericQueryCandidate]: e.target.value,
                                 }))
                              }
                              className="h-8 w-32 text-xs"
                           />
                           <Button
                              type="button"
                              size="sm"
                              disabled={
                                 joiningGroupId === numericQueryCandidate
                              }
                              onClick={() =>
                                 void handleJoinGroup(numericQueryCandidate)
                              }
                           >
                              {joiningGroupId === numericQueryCandidate ? (
                                 <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                 <Plus className="h-3.5 w-3.5" />
                              )}
                              Join & Poll
                           </Button>
                        </div>
                     </div>
                  ) : null}

                  {searchResults.length > 0 ? (
                     <div className="space-y-2">
                        {searchResults.map((group) => (
                           <div
                              key={group.id}
                              className="flex flex-col gap-3 rounded-xl border border-border-default bg-surface-secondary p-3 sm:flex-row sm:items-center sm:justify-between"
                           >
                              <div className="min-w-0 space-y-1">
                                 <div className="flex flex-wrap items-center gap-2">
                                    <span className="truncate text-xs font-semibold text-text-primary">
                                       {group.name}
                                    </span>
                                    <span className="font-mono text-meta text-text-tertiary">
                                       #{group.id}
                                    </span>
                                    {group.isPrivate ? (
                                       <Badge
                                          variant="outline"
                                          className="text-label"
                                       >
                                          Private
                                       </Badge>
                                    ) : null}
                                    {group.joinType === "APPROVAL" ? (
                                       <Badge
                                          variant="outline"
                                          className="border-border-strong bg-surface-nested text-label text-text-secondary"
                                       >
                                          Approval
                                       </Badge>
                                    ) : null}
                                 </div>
                                 <p className="text-meta text-text-tertiary">
                                    {group.memberCount}/{group.maxCapacity}{" "}
                                    members
                                    {group.category
                                       ? ` · ${group.category}`
                                       : ""}
                                    {group.owner ? ` · by ${group.owner}` : ""}
                                 </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                 {group.isJoined ? (
                                    <Button
                                       type="button"
                                       variant="outline"
                                       size="sm"
                                       onClick={() =>
                                          handleTogglePolledGroup(group.id)
                                       }
                                    >
                                       {draft.yptGroupIds.includes(group.id)
                                          ? "Polled"
                                          : "Add to Poll"}
                                    </Button>
                                 ) : (
                                    <>
                                       {group.isPrivate ? (
                                          <Input
                                             type="password"
                                             placeholder="PIN"
                                             value={
                                                groupPasswords[group.id] ?? ""
                                             }
                                             onChange={(e) =>
                                                setGroupPasswords((prev) => ({
                                                   ...prev,
                                                   [group.id]: e.target.value,
                                                }))
                                             }
                                             className="h-8 w-24 text-xs"
                                          />
                                       ) : null}
                                       {group.joinType === "APPROVAL" ? (
                                          <Input
                                             placeholder="Application answer"
                                             value={
                                                groupAnswers[group.id] ?? ""
                                             }
                                             onChange={(e) =>
                                                setGroupAnswers((prev) => ({
                                                   ...prev,
                                                   [group.id]: e.target.value,
                                                }))
                                             }
                                             className="h-8 w-40 text-xs"
                                          />
                                       ) : null}
                                       <Button
                                          type="button"
                                          size="sm"
                                          disabled={joiningGroupId === group.id}
                                          onClick={() =>
                                             void handleJoinGroup(group.id, {
                                                isApproval:
                                                   group.joinType ===
                                                   "APPROVAL",
                                             })
                                          }
                                       >
                                          {joiningGroupId === group.id ? (
                                             <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                          ) : (
                                             <Plus className="h-3.5 w-3.5" />
                                          )}
                                          {group.joinType === "APPROVAL"
                                             ? "Apply"
                                             : "Join & Poll"}
                                       </Button>
                                    </>
                                 )}
                              </div>
                           </div>
                        ))}
                     </div>
                  ) : null}
               </div>
            </section>

            {/* 4. Retention & Database Backups */}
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
                     limits, economy rate, weekly target bounds, groups, and
                     backups so all values inherit `.env` or code defaults.
                     Scoreboard caches will be refreshed immediately.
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

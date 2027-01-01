"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
   previewAnnouncementAction,
   requeueAnnouncementAction,
   saveAnnouncementScheduleAction,
   saveAnnouncementSetupAction,
   saveAnnouncementTemplateAction,
   setAnnouncementKindEnabledAction,
   setAnnouncementsEnabledAction,
   testAnnouncementAction,
} from "../api/announcement.actions";
import {
   draftKeyFor,
   draftsEqual,
   effectiveFormatFor,
   getBaseDraft,
   type AnnouncementDraft,
} from "../domain/announcement-draft";
import { getAnnouncementEventDisplay } from "../domain/announcement-display";
import { getDefaultAnnouncementTemplate } from "../domain/announcement-templates";
import type { AnnouncementFormatValue } from "../domain/announcement-templates";
import type {
   SaveAnnouncementScheduleInput,
   SaveAnnouncementSetupInput,
} from "../domain/announcement.schema";
import type {
   AnnouncementActionResult,
   AnnouncementAdminView,
   AnnouncementGuildOptions,
   AnnouncementKindValue,
   AnnouncementPreview,
} from "../domain/announcement.types";
import { DeliveryHistoryPanel } from "./delivery-history-panel";
import { EventRail } from "./event-rail";
import { groupChannels } from "./guild-comboboxes";
import { MessageEditor } from "./message-editor";
import { MessagePreview } from "./message-preview";
import { SettingsPanel } from "./settings-panel";
import { TimingPanel } from "./timing-panel";

type TabKey = "messages" | "timing" | "history" | "settings";

const TABS: Array<{ value: TabKey; label: string }> = [
   { value: "messages", label: "Messages" },
   { value: "timing", label: "Timing" },
   { value: "history", label: "Delivery history" },
   { value: "settings", label: "Settings" },
];

export function AnnouncementsPanel({
   initialView,
   guildOptions,
}: {
   initialView: AnnouncementAdminView;
   guildOptions: AnnouncementGuildOptions;
}) {
   const router = useRouter();
   const [view, setView] = useState(initialView);
   const [activeTab, setActiveTab] = useState<TabKey>("messages");
   const [activeKind, setActiveKind] =
      useState<AnnouncementKindValue>("CHALLENGE_STARTED");
   const [activeFormat, setActiveFormat] =
      useState<AnnouncementFormatValue | null>(null);
   const [draftOverrides, setDraftOverrides] = useState<
      Record<string, AnnouncementDraft>
   >({});
   const [busy, setBusy] = useState<string | null>(null);
   const [preview, setPreview] = useState<AnnouncementPreview | null>(null);
   const [previewUpdating, setPreviewUpdating] = useState(false);
   const [previewError, setPreviewError] = useState<string | null>(null);

   const previewRequestId = useRef(0);
   const tabRefs = useRef<Record<TabKey, HTMLButtonElement | null>>({
      messages: null,
      timing: null,
      history: null,
      settings: null,
   });

   const channelGroups = useMemo(
      () => groupChannels(guildOptions.channels),
      [guildOptions.channels]
   );
   const liveMentionLabels = useMemo(
      () => ({
         ...Object.fromEntries(
            guildOptions.roles.map((role) => [role.id, role.name])
         ),
         ...Object.fromEntries(
            guildOptions.channels.map((channel) => [channel.id, channel.name])
         ),
      }),
      [guildOptions.roles, guildOptions.channels]
   );

   const normalizedFormat = effectiveFormatFor(activeKind, activeFormat);
   const activeKey = draftKeyFor(activeKind, normalizedFormat);
   const baseInfo = useMemo(
      () => getBaseDraft(activeKind, normalizedFormat, view.templates),
      [activeKind, normalizedFormat, view.templates]
   );
   const draft = draftOverrides[activeKey] ?? baseInfo.draft;
   const dirty =
      Boolean(draftOverrides[activeKey]) && !draftsEqual(draft, baseInfo.draft);

   const eventDisplay = getAnnouncementEventDisplay(
      activeKind,
      view.reminderLeadHours
   );
   const effectiveEnabled = view.settings.enabled && view.schedule.enabled;
   const isBusy = busy !== null;

   const defaultChannelName =
      view.settings.channelId !== null
         ? (guildOptions.channels.find(
              (channel) => channel.id === view.settings.channelId
           )?.name ?? null)
         : null;
   const defaultChannelLabel = defaultChannelName
      ? `#${defaultChannelName}`
      : null;
   const hasDefaultChannel = view.settings.channelId !== null;

   const selectedChannelId = draft.channelId || view.settings.channelId || "";
   const selectedChannelName =
      selectedChannelId !== ""
         ? (guildOptions.channels.find(
              (channel) => channel.id === selectedChannelId
           )?.name ?? null)
         : null;
   const previewChannelLabel =
      selectedChannelName ??
      (draft.channelId
         ? "selected channel"
         : hasDefaultChannel
           ? "default channel"
           : "choose a channel");
   const testHint = "Sends a test message to your Discord DMs.";

   const applyView = (
      next: AnnouncementAdminView,
      options?: { clearDraftKey?: string }
   ) => {
      setView(next);
      if (options?.clearDraftKey) {
         const clearKey = options.clearDraftKey;
         setDraftOverrides((current) => {
            if (!(clearKey in current)) return current;
            const copy = { ...current };
            delete copy[clearKey];
            return copy;
         });
      }
   };

   const runAction = async (
      actionKey: string,
      action: () => Promise<AnnouncementActionResult<AnnouncementAdminView>>,
      successMessage?: string,
      clearDraftKey?: string
   ): Promise<boolean> => {
      setBusy(actionKey);
      try {
         const result = await action();
         if (!result.ok) {
            toast.error(result.message);
            return false;
         }
         applyView(result.data, { clearDraftKey });
         if (successMessage) toast.success(successMessage);
         return true;
      } catch {
         toast.error("Something went wrong. Try again.");
         return false;
      } finally {
         setBusy(null);
      }
   };

   const updateDraft = (patch: Partial<AnnouncementDraft>) => {
      setDraftOverrides((current) => {
         const base = current[activeKey] ?? baseInfo.draft;
         return {
            ...current,
            [activeKey]: { ...base, ...patch },
         };
      });
   };

   const handleSelectKind = (kind: AnnouncementKindValue) => {
      setActiveKind(kind);
      if (kind === "ENROLLMENT_REMINDER") setActiveFormat(null);
      setPreview(null);
      setPreviewError(null);
   };

   const handleFormatChange = (format: AnnouncementFormatValue | null) => {
      if (activeKind === "ENROLLMENT_REMINDER") return;
      setActiveFormat(format);
      setPreview(null);
      setPreviewError(null);
   };

   const handleMasterToggle = async () => {
      const next = !effectiveEnabled;
      const previous = view;
      setView((current) => ({
         ...current,
         settings: { ...current.settings, enabled: next },
         schedule: { ...current.schedule, enabled: next },
      }));
      setBusy("master");
      try {
         const result = await setAnnouncementsEnabledAction({ enabled: next });
         if (!result.ok) {
            setView(previous);
            toast.error(result.message);
            return;
         }
         applyView(result.data);
         toast.success(
            next ? "Announcements turned on." : "Announcements turned off."
         );
      } catch {
         setView(previous);
         toast.error("Could not update announcements. Try again.");
      } finally {
         setBusy(null);
      }
   };

   const handleToggleEvent = async (
      kind: AnnouncementKindValue,
      enabled: boolean
   ) => {
      const display = getAnnouncementEventDisplay(kind, view.reminderLeadHours);
      await runAction(
         `toggle:${kind}`,
         () => setAnnouncementKindEnabledAction({ kind, enabled }),
         `${display.label} turned ${enabled ? "on" : "off"}.`
      );
   };

   const handleSaveTemplate = async () => {
      await runAction(
         "save-template",
         () =>
            saveAnnouncementTemplateAction({
               kind: activeKind,
               format: normalizedFormat,
               title: draft.title,
               body: draft.body,
               channelId: draft.channelId || null,
            }),
         `${eventDisplay.label} saved.`,
         activeKey
      );
   };

   const handleResetTemplate = () => {
      const fallback = getDefaultAnnouncementTemplate(
         activeKind,
         normalizedFormat
      );
      setDraftOverrides((current) => ({
         ...current,
         [activeKey]: {
            title: fallback.title,
            body: fallback.body,
            channelId: "",
         },
      }));
      toast.info("Default copy loaded. Save changes to keep it.");
   };

   useEffect(() => {
      if (activeTab !== "messages") return;
      const title = draft.title;
      const body = draft.body;

      if (!title.trim() || !body.trim()) {
         previewRequestId.current += 1;
         setPreview(null);
         setPreviewUpdating(false);
         setPreviewError(null);
         return;
      }

      const requestId = ++previewRequestId.current;
      setPreviewUpdating(true);

      const timeout = window.setTimeout(async () => {
         try {
            const result = await previewAnnouncementAction({
               kind: activeKind,
               format: normalizedFormat,
               title,
               body,
            });
            if (requestId !== previewRequestId.current) return;
            if (result.ok) {
               setPreview(result.data);
               setPreviewError(null);
            } else {
               setPreviewError(result.message);
            }
         } catch {
            if (requestId === previewRequestId.current) {
               setPreviewError("Could not render the preview.");
            }
         } finally {
            if (requestId === previewRequestId.current) {
               setPreviewUpdating(false);
            }
         }
      }, 300);

      return () => window.clearTimeout(timeout);
   }, [activeTab, activeKind, normalizedFormat, draft.title, draft.body]);

   const handleTest = async () => {
      if (!draft.title.trim() || !draft.body.trim()) {
         toast.error("Add a title and message before sending a test.");
         return;
      }

      setBusy("test");
      try {
         const result = await testAnnouncementAction({
            kind: activeKind,
            format: normalizedFormat,
            title: draft.title,
            body: draft.body,
         });
         if (result.ok) {
            toast.success("Test message sent to your Discord DMs.");
         } else {
            toast.error(result.message);
         }
      } catch {
         toast.error("Could not send the test message. Try again.");
      } finally {
         setBusy(null);
      }
   };

   const handleSaveTiming = (input: SaveAnnouncementScheduleInput) =>
      runAction(
         "save-timing",
         () => saveAnnouncementScheduleAction(input),
         "Timing saved."
      );

   const handleSaveSetup = (input: SaveAnnouncementSetupInput) =>
      runAction(
         "save-settings",
         () => saveAnnouncementSetupAction(input),
         "Settings saved."
      );

   const handleRequeue = async (outboxId: string) => {
      await runAction(
         `requeue:${outboxId}`,
         () => requeueAnnouncementAction({ outboxId }),
         "Message added back to the queue."
      );
   };

   const handleTabKeyDown = (
      event: React.KeyboardEvent<HTMLButtonElement>,
      index: number
   ) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      const direction = event.key === "ArrowRight" ? 1 : -1;
      const next = TABS[(index + direction + TABS.length) % TABS.length]!;
      setActiveTab(next.value);
      tabRefs.current[next.value]?.focus();
   };

   const busyRequeueId =
      busy && busy.startsWith("requeue:")
         ? busy.slice("requeue:".length)
         : null;

   return (
      <div className="space-y-0">
         <header className="flex flex-col items-stretch justify-between gap-4 border-b border-border-default pb-5 sm:flex-row sm:items-start">
            <div>
               <p className="mb-2 text-sm text-text-muted">
                  Admin<span className="mx-1.5">/</span>
                  <strong className="font-medium text-text-secondary">
                     Announcements
                  </strong>
               </p>
               <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight text-text-primary sm:text-display-sm">
                  Challenge announcements
               </h1>
               <p className="mt-2 max-w-[580px] text-sm leading-relaxed text-text-muted">
                  Messages HoldMeToIt posts in Discord as a challenge moves from
                  creation to final results.
               </p>
            </div>

            <div className="flex min-h-11 w-fit items-center gap-2 rounded-xl border border-border-default bg-surface-primary px-3 py-1">
               <Label
                  htmlFor="announcements-master"
                  className="cursor-pointer text-sm font-medium text-text-secondary"
               >
                  Announcements
               </Label>
               <span
                  aria-live="polite"
                  className={cn(
                     "min-w-8 text-sm",
                     effectiveEnabled
                        ? "text-feedback-success-text"
                        : "text-text-muted"
                  )}
               >
                  {effectiveEnabled ? "On" : "Off"}
               </span>
               <Switch
                  id="announcements-master"
                  checked={effectiveEnabled}
                  onCheckedChange={() => void handleMasterToggle()}
                  disabled={isBusy}
                  aria-label="All announcements"
               />
            </div>
         </header>

         <div
            role="tablist"
            aria-label="Announcement sections"
            className="mt-5 flex gap-6 overflow-x-auto border-b border-border-default"
         >
            {TABS.map((tab, index) => {
               const selected = activeTab === tab.value;
               return (
                  <button
                     key={tab.value}
                     ref={(node) => {
                        tabRefs.current[tab.value] = node;
                     }}
                     type="button"
                     role="tab"
                     id={`announcement-tab-${tab.value}`}
                     aria-selected={selected}
                     aria-controls={`announcement-panel-${tab.value}`}
                     tabIndex={selected ? 0 : -1}
                     onClick={() => setActiveTab(tab.value)}
                     onKeyDown={(event) => handleTabKeyDown(event, index)}
                     className={cn(
                        "-mb-px min-h-11 shrink-0 border-b-2 border-transparent px-0.5 pb-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus",
                        selected
                           ? "border-text-primary font-semibold text-text-primary"
                           : "text-text-muted hover:text-text-primary"
                     )}
                  >
                     {tab.label}
                  </button>
               );
            })}
         </div>

         {!guildOptions.available ? (
            <div
               role="alert"
               className="mt-5 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-feedback-warning/30 bg-feedback-warning-bg px-4 py-3 text-sm text-feedback-warning-text"
            >
               <p className="max-w-2xl leading-relaxed">
                  Discord roles and channels could not be loaded. You can still
                  enter IDs manually below; details are in Roles &amp; settings.
               </p>
               <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => router.refresh()}
                  className="min-h-11 sm:min-h-9"
               >
                  <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                  Reload
               </Button>
            </div>
         ) : null}

         <div
            id="announcement-panel-messages"
            role="tabpanel"
            aria-labelledby="announcement-tab-messages"
            hidden={activeTab !== "messages"}
         >
            <div className="mt-5 grid grid-cols-1 overflow-hidden rounded-2xl border border-border-default bg-surface-primary md:grid-cols-[196px_minmax(0,1fr)] lg:grid-cols-[200px_minmax(0,1fr)_280px] xl:grid-cols-[236px_minmax(0,1fr)_348px]">
               <EventRail
                  activeKind={activeKind}
                  templates={view.templates}
                  reminderLeadHours={view.reminderLeadHours}
                  disabled={isBusy}
                  onSelect={handleSelectKind}
                  onToggle={(kind, enabled) =>
                     void handleToggleEvent(kind, enabled)
                  }
               />
               <MessageEditor
                  kind={activeKind}
                  format={normalizedFormat}
                  showFormats={activeKind !== "ENROLLMENT_REMINDER"}
                  formatNote={baseInfo.formatNote}
                  eventLabel={eventDisplay.label}
                  eventTiming={eventDisplay.timing}
                  draft={draft}
                  dirty={dirty}
                  saving={busy === "save-template"}
                  disabled={isBusy}
                  emojis={guildOptions.emojis}
                  guildOptions={guildOptions}
                  channelGroups={channelGroups}
                  defaultChannelLabel={defaultChannelLabel}
                  hasDefaultChannel={hasDefaultChannel}
                  onDraftChange={updateDraft}
                  onFormatChange={handleFormatChange}
                  onSave={() => void handleSaveTemplate()}
                  onReset={handleResetTemplate}
               />
               <MessagePreview
                  preview={preview}
                  updating={previewUpdating}
                  error={previewError}
                  channelLabel={previewChannelLabel}
                  mentionLabels={liveMentionLabels}
                  testHint={testHint}
                  sending={busy === "test"}
                  onTest={() => void handleTest()}
               />
            </div>
         </div>

         <div
            id="announcement-panel-timing"
            role="tabpanel"
            aria-labelledby="announcement-tab-timing"
            hidden={activeTab !== "timing"}
         >
            <TimingPanel
               schedule={view.schedule}
               reminderLeadHours={view.reminderLeadHours}
               saving={busy === "save-timing"}
               onSave={handleSaveTiming}
            />
         </div>

         <div
            id="announcement-panel-history"
            role="tabpanel"
            aria-labelledby="announcement-tab-history"
            hidden={activeTab !== "history"}
         >
            <DeliveryHistoryPanel
               outbox={view.outbox}
               guildOptions={guildOptions}
               busyId={busyRequeueId}
               onRequeue={(outboxId) => void handleRequeue(outboxId)}
            />
         </div>

         <div
            id="announcement-panel-settings"
            role="tabpanel"
            aria-labelledby="announcement-tab-settings"
            hidden={activeTab !== "settings"}
         >
            <SettingsPanel
               guildOptions={guildOptions}
               channelId={view.settings.channelId}
               channelGroups={channelGroups}
               saving={busy === "save-settings"}
               onSave={handleSaveSetup}
            />
         </div>
      </div>
   );
}

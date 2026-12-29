"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
   Bell,
   CalendarClock,
   ListChecks,
   MessageSquareText,
   RefreshCw,
   Save,
   Send,
   Settings2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
   Combobox,
   type ComboboxGroup,
   type ComboboxOption,
} from "@/components/ui/combobox";
import { Switch } from "@/components/ui/switch";
import { EmojiAutocompleteField } from "./emoji-autocomplete-field";
import {
   previewAnnouncementAction,
   requeueAnnouncementAction,
   saveAnnouncementConfigAction,
   saveAnnouncementScheduleAction,
   saveAnnouncementSettingsAction,
   saveAnnouncementTemplateAction,
   testAnnouncementAction,
} from "../api/announcement.actions";
import {
   ANNOUNCEMENT_FORMATS,
   ANNOUNCEMENT_KINDS,
   ANNOUNCEMENT_PLACEHOLDERS,
   getAnnouncementKindMeta,
   getDefaultAnnouncementTemplate,
   type AnnouncementFormatValue,
} from "../domain/announcement-templates";
import { isAnnouncementEnabled } from "../domain/announcement-resolution";
import type {
   AnnouncementAdminView,
   AnnouncementConfigView,
   AnnouncementGuildChannelOption,
   AnnouncementGuildOptions,
   AnnouncementGuildRoleOption,
   AnnouncementKindValue,
   AnnouncementPreview,
   AnnouncementTemplateView,
} from "../domain/announcement.types";

const STATUS_STYLES: Record<string, string> = {
   PENDING: "border-amber-500/30 bg-amber-500/10 text-amber-400",
   SENT: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
   FAILED: "border-red-500/30 bg-red-500/10 text-red-400",
   SKIPPED: "border-zinc-500/30 bg-zinc-500/10 text-zinc-400",
};

const NONE_OPTION = "__none__";

const CONFIG_ROLE_FIELDS: ReadonlyArray<{
   field: keyof AnnouncementConfigView;
   label: string;
}> = [
   { field: "pingRoleId", label: "Ping role (PING_ROLE)" },
   {
      field: "participantRoleId",
      label: "Participant role (PARTICIPANT_ROLE)",
   },
   { field: "rewardRoleId", label: "Reward role (REWARD_ROLE)" },
   { field: "winnerRoleId", label: "Winner role (WINNER_ROLE)" },
   { field: "loserRoleId", label: "Loser role (LOSER_ROLE)" },
];

function toSelectValue(id: string | null | undefined): string {
   const trimmed = id?.trim();
   return trimmed ? trimmed : NONE_OPTION;
}

function fromSelectValue(value: string): string {
   return value === NONE_OPTION ? "" : value;
}

interface ChannelGroup {
   key: string;
   label: string;
   channels: AnnouncementGuildChannelOption[];
}

function groupChannels(
   channels: AnnouncementGuildChannelOption[]
): ChannelGroup[] {
   const groups = new Map<string, ChannelGroup>();
   for (const channel of channels) {
      const key = channel.categoryId ?? "__uncategorized";
      const existing = groups.get(key);
      if (existing) {
         existing.channels.push(channel);
         continue;
      }
      groups.set(key, {
         key,
         label: channel.categoryName ?? "Uncategorized",
         channels: [channel],
      });
   }
   return [...groups.values()];
}

function RoleCombobox({
   id,
   value,
   roles,
   onChange,
}: {
   id: string;
   value: string | null;
   roles: AnnouncementGuildRoleOption[];
   onChange: (value: string) => void;
}) {
   const current = toSelectValue(value);
   const showUnknown =
      current !== NONE_OPTION && !roles.some((role) => role.id === current);
   const options: ComboboxOption[] = [
      { value: NONE_OPTION, label: "No role" },
      ...(showUnknown
         ? [{ value: current, label: `Role unavailable (${current})` }]
         : []),
      ...roles.map((role) => ({
         value: role.id,
         label: `@${role.name}`,
      })),
   ];

   return (
      <Combobox
         id={id}
         value={current}
         onValueChange={(next) => onChange(fromSelectValue(next))}
         groups={[{ label: null, options }]}
         placeholder="Select a role"
         searchPlaceholder="Search roles..."
         emptyMessage="No matching roles."
      />
   );
}

function ChannelCombobox({
   id,
   value,
   groups,
   channels,
   noneLabel,
   onChange,
}: {
   id: string;
   value: string | null;
   groups: ChannelGroup[];
   channels: AnnouncementGuildChannelOption[];
   noneLabel: string;
   onChange: (value: string) => void;
}) {
   const current = toSelectValue(value);
   const showUnknown =
      current !== NONE_OPTION &&
      !channels.some((channel) => channel.id === current);
   const comboboxGroups: ComboboxGroup[] = [
      {
         label: null,
         options: [
            { value: NONE_OPTION, label: noneLabel },
            ...(showUnknown
               ? [{ value: current, label: `Channel unavailable (${current})` }]
               : []),
         ],
      },
      ...groups.map((group) => ({
         label: group.label,
         options: group.channels.map((channel) => ({
            value: channel.id,
            label: `#${channel.name}`,
         })),
      })),
   ];

   return (
      <Combobox
         id={id}
         value={current}
         onValueChange={(next) => onChange(fromSelectValue(next))}
         groups={comboboxGroups}
         placeholder="Select a channel"
         searchPlaceholder="Search channels..."
         emptyMessage="No matching channels."
      />
   );
}

interface DraftState {
   title: string;
   body: string;
   channelId: string;
   enabled: boolean;
}

type FormatValue = AnnouncementFormatValue;

/** Draft key: one editor state per (kind, format) pair. */
function draftKey(kind: AnnouncementKindValue, format: FormatValue | null) {
   return `${kind}|${format ?? "ALL"}`;
}

function toDraft(
   kind: AnnouncementKindValue,
   format: FormatValue | null,
   template: AnnouncementTemplateView | undefined
): DraftState {
   if (template) {
      return {
         title: template.title,
         body: template.body,
         channelId: template.channelId ?? "",
         enabled: template.enabled,
      };
   }
   const fallback = getDefaultAnnouncementTemplate(kind, format);
   return {
      title: fallback.title,
      body: fallback.body,
      channelId: "",
      enabled: true,
   };
}

function buildDrafts(view: AnnouncementAdminView): Record<string, DraftState> {
   const drafts: Record<string, DraftState> = {};
   for (const { kind } of ANNOUNCEMENT_KINDS) {
      for (const format of [
         null,
         ...ANNOUNCEMENT_FORMATS.map((f) => f.value),
      ] as Array<FormatValue | null>) {
         drafts[draftKey(kind, format)] = toDraft(
            kind,
            format,
            view.templates.find(
               (template) =>
                  template.kind === kind && (template.format ?? null) === format
            )
         );
      }
   }
   return drafts;
}

/**
 * Admin console for editing challenge announcement templates, scheduler
 * offsets, delivery settings and re-queueing failed outbox rows.
 */
export function AnnouncementsPanel({
   initialView,
   guildOptions,
}: {
   initialView: AnnouncementAdminView;
   guildOptions: AnnouncementGuildOptions;
}) {
   const router = useRouter();
   const [view, setView] = useState(initialView);
   const [activeKind, setActiveKind] =
      useState<AnnouncementKindValue>("CHALLENGE_STARTED");
   const [activeFormat, setActiveFormat] = useState<FormatValue | null>(null);
   const [drafts, setDrafts] = useState<Record<string, DraftState>>(() =>
      buildDrafts(initialView)
   );
   const [schedule, setSchedule] = useState(initialView.schedule);
   const [settings, setSettings] = useState(initialView.settings);
   const [config, setConfig] = useState(initialView.config);
   const [preview, setPreview] = useState<AnnouncementPreview | null>(null);
   const [message, setMessage] = useState<string | null>(null);
   const [isPending, startTransition] = useTransition();
   const channelGroups = useMemo(
      () => groupChannels(guildOptions.channels),
      [guildOptions.channels]
   );

   const activeKey = draftKey(activeKind, activeFormat);
   const activeDraft = drafts[activeKey]!;
   const activeMeta = getAnnouncementKindMeta(activeKind);
   const hasStoredTemplate = view.templates.some(
      (template) =>
         template.kind === activeKind &&
         (template.format ?? null) === activeFormat
   );

   /** On the "All formats" view one switch per kind; otherwise just the active kind. */
   const kindsForToggle: AnnouncementKindValue[] =
      activeFormat === null
         ? ANNOUNCEMENT_KINDS.map(({ kind }) => kind)
         : [activeKind];

   /** Effective on/off per kind for the current format, from every matching row. */
   const kindEnabled = useMemo(() => {
      const state: Partial<Record<AnnouncementKindValue, boolean>> = {};
      for (const kind of kindsForToggle) {
         state[kind] = isAnnouncementEnabled(
            view.templates.filter((template) => template.kind === kind),
            null,
            activeFormat
         );
      }
      return state;
   }, [view.templates, activeFormat, kindsForToggle.join(",")]);

   const outboxStats = useMemo(() => {
      const counts = { PENDING: 0, SENT: 0, FAILED: 0, SKIPPED: 0 };
      for (const row of view.outbox) counts[row.status] += 1;
      return counts;
   }, [view.outbox]);

   const updateDraft = (patch: Partial<DraftState>) => {
      setDrafts((current) => ({
         ...current,
         [activeKey]: { ...current[activeKey]!, ...patch },
      }));
   };

   const updateConfig = (
      field: keyof AnnouncementConfigView,
      value: string
   ) => {
      setConfig((current) => ({ ...current, [field]: value }));
   };

   const applyView = (next: AnnouncementAdminView) => {
      setView(next);
      setDrafts(buildDrafts(next));
      setSchedule(next.schedule);
      setSettings(next.settings);
      setConfig(next.config);
   };

   const run = (
      action: () => Promise<
         | { ok: true; data: AnnouncementAdminView }
         | { ok: false; message: string }
      >,
      success: string
   ) => {
      startTransition(async () => {
         const result = await action();
         if (result.ok) {
            applyView(result.data);
            setMessage(success);
         } else {
            setMessage(result.message);
         }
      });
   };

   const handleSaveTemplate = () =>
      run(
         () =>
            saveAnnouncementTemplateAction({
               kind: activeKind,
               format: activeFormat,
               title: activeDraft.title,
               body: activeDraft.body,
               channelId: activeDraft.channelId || null,
               // Only `handleToggleKind` flips the switch; saving copy must not
               // silently re-enable a kind the admin turned off.
               enabled: true,
            }),
         `${activeMeta.label}${activeFormat ? ` (${activeFormat})` : " (all formats)"} template saved.`
      );

   const handleSaveSchedule = () =>
      run(
         () =>
            saveAnnouncementScheduleAction({
               enabled: schedule.enabled,
               createdLeadSec: schedule.createdLeadSec,
               teamFormationSec: schedule.teamFormationSec,
               startedOffsetSec: schedule.startedOffsetSec,
               endedOffsetSec: schedule.endedOffsetSec,
            }),
         "Schedule saved."
      );

   const handleSaveSettings = () =>
      run(
         () =>
            saveAnnouncementSettingsAction({
               channelId: settings.channelId || null,
               enabled: settings.enabled,
            }),
         "Delivery settings saved."
      );

   const handleSaveConfig = () =>
      run(
         () => saveAnnouncementConfigAction(config),
         "Announcement placeholder settings saved."
      );

   const handleLoadDefault = () => {
      const fallback = getDefaultAnnouncementTemplate(activeKind, activeFormat);
      updateDraft({ title: fallback.title, body: fallback.body });
      setMessage(
         `${activeMeta.label} default copy loaded into the editor (not saved yet).`
      );
   };

   const handlePreview = () => {
      startTransition(async () => {
         const result = await previewAnnouncementAction({
            title: activeDraft.title,
            body: activeDraft.body,
         });
         if (result.ok) setPreview(result.data);
         else setMessage(result.message);
      });
   };

   const handleTest = () => {
      const channelId = activeDraft.channelId || settings.channelId || "";
      if (!channelId) {
         setMessage(
            "Set a channel override or default channel before sending a test."
         );
         return;
      }

      startTransition(async () => {
         const result = await testAnnouncementAction({
            channelId,
            title: activeDraft.title,
            body: activeDraft.body,
         });
         setMessage(
            result.ok
               ? `Test message sent to channel ${result.data.channelId}.`
               : result.message
         );
      });
   };

   const handleRequeue = (outboxId: string) =>
      run(
         () => requeueAnnouncementAction({ outboxId }),
         "Announcement re-queued."
      );

   /**
    * Persists the per-kind toggle. Toggles are additive kill switches, so:
    * - turning off writes `enabled: false` on the row for this (kind, format);
    * - turning on re-enables every matching row, otherwise a disabled shared
    *   row would keep the kind muted no matter what the switch shows.
    */
   const handleToggleKind = (kind: AnnouncementKindValue, checked: boolean) => {
      const key = draftKey(kind, activeFormat);
      const draft = drafts[key]!;
      const rows = view.templates.filter(
         (template) =>
            template.kind === kind &&
            ((template.format ?? null) === activeFormat ||
               (template.format ?? null) === null)
      );

      startTransition(async () => {
         if (!checked) {
            const result = await saveAnnouncementTemplateAction({
               kind,
               format: activeFormat,
               title: draft.title,
               body: draft.body,
               channelId: draft.channelId || null,
               enabled: false,
            });
            if (result.ok) applyView(result.data);
            else setMessage(result.message);
            return;
         }

         for (const template of rows) {
            if (template.enabled) continue;
            const result = await saveAnnouncementTemplateAction({
               kind,
               format: template.format,
               title: template.title,
               body: template.body,
               channelId: template.channelId,
               enabled: true,
            });
            if (!result.ok) {
               setMessage(result.message);
               return;
            }
            applyView(result.data);
         }
      });
   };

   return (
      <div className="space-y-6">
         <div className="rounded-3xl border border-border-default bg-surface-primary p-6 shadow-xl">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
               <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-1/30 bg-brand-1/10 text-brand-1">
                     <Bell className="h-6 w-6" />
                  </div>
                  <div>
                     <h1 className="font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
                        Challenge Announcements
                     </h1>
                     <p className="mt-0.5 text-xs text-text-tertiary">
                        Edit lifecycle messages, schedule their timing, and
                        monitor Discord delivery.
                     </p>
                  </div>
               </div>
               {message ? (
                  <p className="text-xs text-text-secondary">{message}</p>
               ) : null}
            </div>
         </div>

         <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="rounded-3xl border border-border-default bg-surface-primary p-6 shadow-xl">
               <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white">
                  <MessageSquareText className="h-4 w-4 text-brand-1" />
                  Message templates
               </h2>

               <div className="mt-4 flex flex-wrap gap-2">
                  {ANNOUNCEMENT_KINDS.map(({ kind, label }) => (
                     <Button
                        key={kind}
                        type="button"
                        size="sm"
                        variant={kind === activeKind ? "default" : "outline"}
                        onClick={() => setActiveKind(kind)}
                     >
                        {label}
                     </Button>
                  ))}
               </div>

               <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-text-tertiary">
                     Format
                  </span>
                  {[
                     { value: null, label: "All formats" },
                     ...ANNOUNCEMENT_FORMATS,
                  ].map(({ value, label }) => (
                     <Button
                        key={value ?? "ALL"}
                        type="button"
                        size="sm"
                        variant={value === activeFormat ? "default" : "outline"}
                        onClick={() => setActiveFormat(value)}
                     >
                        {label}
                     </Button>
                  ))}
               </div>

               <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-border-default bg-surface-elevated px-3 py-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-text-tertiary">
                     Send this event
                  </span>
                  {kindsForToggle.map((kind) => (
                     <label
                        key={kind}
                        className="flex items-center gap-1.5 text-[11px] text-text-secondary"
                     >
                        <Switch
                           checked={kindEnabled[kind] ?? true}
                           onCheckedChange={(checked) =>
                              handleToggleKind(kind, checked)
                           }
                           disabled={isPending}
                        />
                        {getAnnouncementKindMeta(kind).label}
                     </label>
                  ))}
               </div>

               <p className="mt-3 text-xs text-text-tertiary">
                  {activeMeta.description} {activeMeta.when}
                  {activeFormat
                     ? ` Editing the ${activeFormat} variant; challenges without a variant use "All formats".`
                     : " This copy applies to every format unless a format-specific variant exists."}
                  {hasStoredTemplate
                     ? ""
                     : " No saved override yet - showing the built-in default."}
               </p>

               <div className="mt-4 space-y-4">
                  <div className="space-y-2">
                     <Label htmlFor="announcement-title">Title</Label>
                     <EmojiAutocompleteField
                        key={`${activeKey}:title`}
                        id="announcement-title"
                        value={activeDraft.title}
                        maxLength={256}
                        emojis={guildOptions.emojis}
                        onChange={(title) => updateDraft({ title })}
                     />
                  </div>

                  <div className="space-y-2">
                     <Label htmlFor="announcement-body">Message</Label>
                     <EmojiAutocompleteField
                        key={`${activeKey}:body`}
                        id="announcement-body"
                        multiline
                        rows={8}
                        value={activeDraft.body}
                        maxLength={8000}
                        emojis={guildOptions.emojis}
                        onChange={(body) => updateDraft({ body })}
                     />
                     <details className="rounded-xl border border-border-default bg-surface-elevated px-3 py-2">
                        <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-wider text-text-tertiary">
                           Placeholders ({ANNOUNCEMENT_PLACEHOLDERS.length}{" "}
                           groups)
                        </summary>
                        <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto pr-1 text-[11px] text-text-tertiary">
                           {ANNOUNCEMENT_PLACEHOLDERS.map((placeholder) => (
                              <li key={placeholder.token}>
                                 <code className="text-text-secondary">{`{${placeholder.token}}`}</code>
                                 {placeholder.aliases.length
                                    ? ` (${placeholder.aliases
                                         .map((alias) => `{${alias}}`)
                                         .join(", ")})`
                                    : ""}{" "}
                                 - {placeholder.description}
                              </li>
                           ))}
                           <li>
                              Indexed slots: <code>{`{TEAM_1_NAME}`}</code>..
                              <code>{`{TEAM_4_MEMBERS}`}</code>,{" "}
                              <code>{`{DUO_1_NAME}`}</code>..
                              <code>{`{DUO_3_AVG}`}</code>,{" "}
                              <code>{`{TOP_1_USER}`}</code>,{" "}
                              <code>{`{MVP_1_USER}`}</code>,{" "}
                              <code>{`{T1_TOP_1}`}</code>, etc.
                           </li>
                        </ul>
                     </details>
                     <p className="text-[11px] text-text-tertiary">
                        Mentions: tag roles with &lt;@&amp;ROLE_ID&gt; and users
                        with &lt;@USER_ID&gt; (or pick roles from the dropdowns
                        on the right; ACC_CHAT, WEEKLY_TODO_CHANNEL and
                        DAILY_TODO_CHANNEL are fixed constants). Server emojis:
                        type &quot;:&quot; in the title or message to
                        autocomplete a server emoji (inserted as Discord emoji
                        markup like &lt;:name:id&gt;).
                        {guildOptions.available &&
                        guildOptions.emojis.length === 0
                           ? " No server emojis loaded (the bot may lack Manage Emojis and Stickers)."
                           : ""}
                     </p>
                  </div>

                  <div className="space-y-2">
                     <Label htmlFor="announcement-channel">
                        Channel override (optional)
                     </Label>
                     {guildOptions.available ? (
                        <>
                           <ChannelCombobox
                              id="announcement-channel"
                              value={activeDraft.channelId}
                              groups={channelGroups}
                              channels={guildOptions.channels}
                              noneLabel="Use default channel"
                              onChange={(channelId) =>
                                 updateDraft({ channelId })
                              }
                           />
                           {guildOptions.channels.length === 0 ? (
                              <p className="text-[11px] text-text-tertiary">
                                 No text or announcement channels found in the
                                 server.
                              </p>
                           ) : null}
                        </>
                     ) : (
                        <Input
                           id="announcement-channel"
                           placeholder="Discord channel snowflake"
                           value={activeDraft.channelId}
                           onChange={(event) =>
                              updateDraft({ channelId: event.target.value })
                           }
                        />
                     )}
                  </div>

                  <div className="flex items-center gap-2">
                     <Switch
                        id="announcement-enabled"
                        checked={activeDraft.enabled}
                        onCheckedChange={(checked) =>
                           updateDraft({ enabled: checked })
                        }
                     />
                     <Label htmlFor="announcement-enabled">
                        Send this announcement
                     </Label>
                  </div>

                  <div className="flex flex-wrap gap-2">
                     <Button
                        type="button"
                        onClick={handleSaveTemplate}
                        disabled={isPending}
                     >
                        <Save className="mr-1 h-4 w-4" />
                        Save template
                     </Button>
                     <Button
                        type="button"
                        variant="outline"
                        onClick={handleLoadDefault}
                        disabled={isPending}
                     >
                        Load default
                     </Button>
                     <Button
                        type="button"
                        variant="outline"
                        onClick={handlePreview}
                        disabled={isPending}
                     >
                        Preview
                     </Button>
                     <Button
                        type="button"
                        variant="outline"
                        onClick={handleTest}
                        disabled={isPending}
                     >
                        <Send className="mr-1 h-4 w-4" />
                        Test
                     </Button>
                  </div>

                  {preview ? (
                     <div className="space-y-2">
                        {preview.parts.map((part, index) => (
                           <div
                              key={index}
                              className="rounded-2xl border border-border-default bg-surface-elevated p-4"
                           >
                              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-text-tertiary">
                                 {preview.partCount > 1
                                    ? `Message ${index + 1} of ${preview.partCount} - ${part.length} / 2000 chars`
                                    : `${part.length} / 2000 chars`}
                              </p>
                              <p className="whitespace-pre-wrap text-xs text-text-secondary">
                                 {part}
                              </p>
                           </div>
                        ))}
                        <p className="text-[11px] text-text-tertiary">
                           {preview.content.length} total characters - will be
                           sent as {preview.partCount} Discord message
                           {preview.partCount === 1 ? "" : "s"}.
                        </p>
                     </div>
                  ) : null}
               </div>
            </div>

            <div className="space-y-6">
               {!guildOptions.available ? (
                  <div
                     role="alert"
                     className="rounded-3xl border border-amber-500/30 bg-amber-500/10 p-5 text-xs text-amber-200 shadow-xl"
                  >
                     <p className="text-sm font-semibold text-amber-100">
                        Discord roles and channels could not be loaded
                     </p>
                     <p className="mt-1 text-amber-200/90">
                        {guildOptions.reason ??
                           "Check the web app Discord configuration."}
                     </p>
                     <p className="mt-1 text-amber-200/80">
                        Check DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, and the
                        bot&apos;s Manage Roles and View Channel permissions.
                        You can still enter role and channel IDs manually below.
                     </p>
                     <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="mt-3"
                        onClick={() => router.refresh()}
                     >
                        <RefreshCw className="mr-1 h-3.5 w-3.5" />
                        Reload
                     </Button>
                  </div>
               ) : null}

               <div className="rounded-3xl border border-border-default bg-surface-primary p-6 shadow-xl">
                  <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white">
                     <Settings2 className="h-4 w-4 text-brand-1" />
                     Delivery
                  </h2>

                  <div className="mt-4 space-y-4">
                     <div className="space-y-2">
                        <Label htmlFor="announcement-default-channel">
                           Default channel
                        </Label>
                        {guildOptions.available ? (
                           <>
                              <ChannelCombobox
                                 id="announcement-default-channel"
                                 value={settings.channelId}
                                 groups={channelGroups}
                                 channels={guildOptions.channels}
                                 noneLabel="Not set"
                                 onChange={(channelId) =>
                                    setSettings((current) => ({
                                       ...current,
                                       channelId,
                                    }))
                                 }
                              />
                              {guildOptions.channels.length === 0 ? (
                                 <p className="text-[11px] text-text-tertiary">
                                    No text or announcement channels found in
                                    the server.
                                 </p>
                              ) : null}
                           </>
                        ) : (
                           <Input
                              id="announcement-default-channel"
                              placeholder="Discord channel snowflake"
                              value={settings.channelId ?? ""}
                              onChange={(event) =>
                                 setSettings((current) => ({
                                    ...current,
                                    channelId: event.target.value,
                                 }))
                              }
                           />
                        )}
                     </div>
                     <div className="flex items-center gap-2">
                        <Switch
                           id="announcement-global-enabled"
                           checked={settings.enabled}
                           onCheckedChange={(checked) =>
                              setSettings((current) => ({
                                 ...current,
                                 enabled: checked,
                              }))
                           }
                        />
                        <Label htmlFor="announcement-global-enabled">
                           Announcements enabled
                        </Label>
                     </div>
                     <Button
                        type="button"
                        variant="outline"
                        onClick={handleSaveSettings}
                        disabled={isPending}
                     >
                        Save delivery
                     </Button>
                  </div>
               </div>

               <div className="rounded-3xl border border-border-default bg-surface-primary p-6 shadow-xl">
                  <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white">
                     <MessageSquareText className="h-4 w-4 text-brand-1" />
                     Message settings
                  </h2>
                  <p className="mt-1 text-[11px] text-text-tertiary">
                     Role mentions used by placeholder tokens. Roles are loaded
                     from your Discord server; ACC_CHAT, WEEKLY_TODO_CHANNEL and
                     DAILY_TODO_CHANNEL are fixed channel constants.
                  </p>

                  <div className="mt-4 space-y-4">
                     {guildOptions.available ? (
                        <div className="grid gap-3 sm:grid-cols-2">
                           {CONFIG_ROLE_FIELDS.map(({ field, label }) => (
                              <div key={field} className="space-y-1">
                                 <Label
                                    htmlFor={`announcement-config-${field}`}
                                 >
                                    {label}
                                 </Label>
                                 <RoleCombobox
                                    id={`announcement-config-${field}`}
                                    value={config[field]}
                                    roles={guildOptions.roles}
                                    onChange={(value) =>
                                       updateConfig(field, value)
                                    }
                                 />
                              </div>
                           ))}
                           {guildOptions.roles.length === 0 ? (
                              <p className="text-[11px] text-text-tertiary sm:col-span-2">
                                 No roles found in the Discord server.
                              </p>
                           ) : null}
                        </div>
                     ) : (
                        <div className="grid gap-2 sm:grid-cols-2">
                           {CONFIG_ROLE_FIELDS.map(({ field, label }) => (
                              <div key={field} className="space-y-1">
                                 <Label
                                    htmlFor={`announcement-config-${field}`}
                                 >
                                    {label}
                                 </Label>
                                 <Input
                                    id={`announcement-config-${field}`}
                                    inputMode="numeric"
                                    value={config[field] ?? ""}
                                    placeholder="Role snowflake"
                                    onChange={(event) =>
                                       updateConfig(field, event.target.value)
                                    }
                                 />
                              </div>
                           ))}
                        </div>
                     )}

                     <Button
                        type="button"
                        variant="outline"
                        onClick={handleSaveConfig}
                        disabled={isPending}
                     >
                        Save message settings
                     </Button>
                  </div>
               </div>

               <div className="rounded-3xl border border-border-default bg-surface-primary p-6 shadow-xl">
                  <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white">
                     <CalendarClock className="h-4 w-4 text-brand-1" />
                     Schedule
                  </h2>
                  <p className="mt-1 text-[11px] text-text-tertiary">
                     Offsets in seconds. Negative start offset = early reminder.
                     The ypt-bot scheduler applies them.
                  </p>

                  <div className="mt-4 grid gap-3">
                     {(
                        [
                           ["createdLeadSec", "Created lead"],
                           ["teamFormationSec", "Team formation delay"],
                           ["startedOffsetSec", "Start offset"],
                           ["endedOffsetSec", "End offset"],
                        ] as const
                     ).map(([field, label]) => (
                        <div key={field} className="space-y-1">
                           <Label htmlFor={`schedule-${field}`}>{label}</Label>
                           <Input
                              id={`schedule-${field}`}
                              type="number"
                              value={schedule[field] ?? ""}
                              onChange={(event) =>
                                 setSchedule((current) => ({
                                    ...current,
                                    [field]:
                                       event.target.value === ""
                                          ? null
                                          : Number(event.target.value),
                                 }))
                              }
                           />
                        </div>
                     ))}
                     <div className="flex items-center gap-2">
                        <Switch
                           id="schedule-enabled"
                           checked={schedule.enabled}
                           onCheckedChange={(checked) =>
                              setSchedule((current) => ({
                                 ...current,
                                 enabled: checked,
                              }))
                           }
                        />
                        <Label htmlFor="schedule-enabled">
                           Scheduler enabled
                        </Label>
                     </div>
                     <Button
                        type="button"
                        variant="outline"
                        onClick={handleSaveSchedule}
                        disabled={isPending}
                     >
                        Save schedule
                     </Button>
                  </div>
               </div>
            </div>
         </div>

         <div className="rounded-3xl border border-border-default bg-surface-primary p-6 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
               <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white">
                  <ListChecks className="h-4 w-4 text-brand-1" />
                  Delivery log
               </h2>
               <div className="flex flex-wrap gap-2 text-[11px]">
                  {Object.entries(outboxStats).map(([status, count]) => (
                     <Badge
                        key={status}
                        variant="outline"
                        className={STATUS_STYLES[status]}
                     >
                        {status}: {count}
                     </Badge>
                  ))}
               </div>
            </div>

            <div className="mt-4 overflow-x-auto">
               <table className="w-full text-left text-xs">
                  <thead className="text-text-tertiary">
                     <tr className="border-b border-border-default">
                        <th className="py-2 pr-4">Kind</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4">Attempts</th>
                        <th className="py-2 pr-4">Created</th>
                        <th className="py-2 pr-4">Error</th>
                        <th className="py-2" />
                     </tr>
                  </thead>
                  <tbody>
                     {view.outbox.length === 0 ? (
                        <tr>
                           <td
                              colSpan={6}
                              className="py-6 text-center text-text-tertiary"
                           >
                              No announcements have been dispatched yet.
                           </td>
                        </tr>
                     ) : (
                        view.outbox.map((row) => (
                           <tr
                              key={row.id}
                              className="border-b border-border-default/60 text-text-secondary"
                           >
                              <td className="py-2 pr-4">{row.kind}</td>
                              <td className="py-2 pr-4">
                                 <Badge
                                    variant="outline"
                                    className={STATUS_STYLES[row.status]}
                                 >
                                    {row.status}
                                 </Badge>
                              </td>
                              <td className="py-2 pr-4">{row.attempts}</td>
                              <td className="py-2 pr-4">
                                 {new Date(row.createdAt).toLocaleString()}
                              </td>
                              <td className="max-w-[24rem] truncate py-2 pr-4">
                                 {row.lastError ?? "—"}
                              </td>
                              <td className="py-2 text-right">
                                 {row.status === "FAILED" ||
                                 row.status === "SKIPPED" ? (
                                    <Button
                                       type="button"
                                       size="sm"
                                       variant="ghost"
                                       disabled={isPending}
                                       onClick={() => handleRequeue(row.id)}
                                    >
                                       <RefreshCw className="h-3.5 w-3.5" />
                                    </Button>
                                 ) : null}
                              </td>
                           </tr>
                        ))
                     )}
                  </tbody>
               </table>
            </div>
         </div>
      </div>
   );
}

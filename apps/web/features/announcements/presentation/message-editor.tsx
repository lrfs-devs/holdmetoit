"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { AnnouncementDraft } from "../domain/announcement-draft";
import {
   ANNOUNCEMENT_FORMATS,
   ANNOUNCEMENT_PLACEHOLDERS,
} from "../domain/announcement-templates";
import type { AnnouncementFormatValue } from "../domain/announcement-templates";
import type {
   AnnouncementGuildOptions,
   AnnouncementKindValue,
} from "../domain/announcement.types";
import { AnnouncementAutocompleteField } from "./announcement-autocomplete-field";
import { ChannelCombobox, type ChannelGroup } from "./guild-comboboxes";
import { VariablePicker } from "./variable-picker";

const FORMAT_OPTIONS: Array<{
   value: AnnouncementFormatValue | null;
   label: string;
}> = [
   { value: null, label: "All formats" },
   ...ANNOUNCEMENT_FORMATS.map((format) => ({
      value: format.value as AnnouncementFormatValue,
      label: format.label,
   })),
];

export function MessageEditor({
   kind,
   format,
   showFormats,
   formatNote,
   eventLabel,
   eventTiming,
   draft,
   dirty,
   saving,
   disabled,
   emojis,
   guildOptions,
   channelGroups,
   defaultChannelLabel,
   hasDefaultChannel,
   onDraftChange,
   onFormatChange,
   onSave,
   onReset,
}: {
   kind: AnnouncementKindValue;
   format: AnnouncementFormatValue | null;
   showFormats: boolean;
   formatNote: string;
   eventLabel: string;
   eventTiming: string;
   draft: AnnouncementDraft;
   dirty: boolean;
   saving: boolean;
   disabled: boolean;
   emojis: AnnouncementGuildOptions["emojis"];
   guildOptions: AnnouncementGuildOptions;
   channelGroups: ChannelGroup[];
   defaultChannelLabel: string | null;
   hasDefaultChannel: boolean;
   onDraftChange: (patch: Partial<AnnouncementDraft>) => void;
   onFormatChange: (format: AnnouncementFormatValue | null) => void;
   onSave: () => void;
   onReset: () => void;
}) {
   const messageFieldRef = React.useRef<
      HTMLInputElement | HTMLTextAreaElement | null
   >(null);
   const draftKey = `${kind}:${format ?? "ALL"}`;

   const insertVariable = (token: string) => {
      const element = messageFieldRef.current;
      const start = element?.selectionStart ?? draft.body.length;
      const end = element?.selectionEnd ?? start;
      const nextBody = `${draft.body.slice(0, start)}${token}${draft.body.slice(end)}`;
      onDraftChange({ body: nextBody });

      const caret = start + token.length;
      const restore = () => {
         element?.focus();
         element?.setSelectionRange(caret, caret);
      };
      if (typeof window !== "undefined" && window.requestAnimationFrame) {
         window.requestAnimationFrame(restore);
      } else {
         window.setTimeout(restore, 0);
      }
   };

   const channelHint = draft.channelId
      ? "Uses this channel only for this message."
      : hasDefaultChannel
        ? defaultChannelLabel
           ? `Uses the default channel, ${defaultChannelLabel}.`
           : "Uses the default channel for announcements."
        : "No default channel is set. Choose a channel here or set one in Settings.";

   return (
      <section
         className="min-w-0 p-5 sm:p-6 xl:p-7"
         aria-label="Message editor"
      >
         <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
               <h2 className="font-display text-xl font-semibold tracking-tight text-text-primary sm:text-[22px]">
                  {eventLabel}
               </h2>
               <p className="mt-1 text-sm text-text-muted">{eventTiming}</p>
            </div>
         </div>

         {showFormats ? (
            <div className="mt-5">
               <div className="flex flex-wrap items-center gap-3">
                  <span
                     id="announcement-format-label"
                     className="text-sm font-medium text-text-secondary"
                  >
                     Applies to
                  </span>
                  <div
                     role="group"
                     aria-labelledby="announcement-format-label"
                     className="inline-flex max-w-full overflow-x-auto rounded-lg border border-border-default bg-surface-secondary p-0.5"
                  >
                     {FORMAT_OPTIONS.map((option) => {
                        const selected = format === option.value;
                        return (
                           <button
                              key={option.value ?? "ALL"}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => onFormatChange(option.value)}
                              disabled={disabled}
                              className={cn(
                                 "min-h-11 shrink-0 rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus sm:min-h-9",
                                 selected
                                    ? "bg-surface-nested font-semibold text-text-primary"
                                    : "text-text-muted hover:text-text-primary"
                              )}
                           >
                              {option.label}
                           </button>
                        );
                     })}
                  </div>
               </div>
               <p className="mt-2 text-[13px] leading-relaxed text-text-muted">
                  {formatNote}
               </p>
            </div>
         ) : (
            <p className="mt-3 text-[13px] leading-relaxed text-text-muted">
               {formatNote}
            </p>
         )}

         <div className="mt-5 space-y-2">
            <Label
               htmlFor="announcement-title"
               className="text-sm font-medium text-text-secondary"
            >
               Title
            </Label>
            <AnnouncementAutocompleteField
               key={`${draftKey}:title`}
               id="announcement-title"
               value={draft.title}
               maxLength={256}
               disabled={disabled}
               emojis={emojis}
               roles={guildOptions.roles}
               onChange={(title) => onDraftChange({ title })}
            />
         </div>

         <div className="mt-4 space-y-2">
            <div className="flex min-h-8 items-center justify-between gap-2">
               <Label
                  htmlFor="announcement-body"
                  className="text-sm font-medium text-text-secondary"
               >
                  Message
               </Label>
               <VariablePicker onInsert={insertVariable} disabled={disabled} />
            </div>
            <AnnouncementAutocompleteField
               key={`${draftKey}:body`}
               id="announcement-body"
               multiline
               rows={14}
               value={draft.body}
               maxLength={8000}
               disabled={disabled}
               emojis={emojis}
               roles={guildOptions.roles}
               inputRef={messageFieldRef}
               className="min-h-[280px]"
               onChange={(body) => onDraftChange({ body })}
            />
            <p className="text-[13px] leading-relaxed text-text-muted">
               Type @ to mention a server role, or : to pick a server emoji.
               Variables fill in automatically when the message sends.
            </p>

            <details className="rounded-lg border border-border-default bg-surface-secondary px-3 py-1.5">
               <summary className="flex min-h-10 cursor-pointer items-center text-[13px] font-medium text-text-secondary">
                  Technical variable reference
               </summary>
               <p className="mt-2 text-[13px] leading-relaxed text-text-muted">
                  Add variables with the picker above. Full names and aliases
                  for reference:
               </p>
               <ul className="mt-2 max-h-64 list-disc space-y-1 overflow-y-auto pl-5 pr-1 text-[13px] leading-relaxed text-text-muted">
                  {ANNOUNCEMENT_PLACEHOLDERS.map((placeholder) => (
                     <li key={placeholder.token}>
                        <code className="font-mono text-text-secondary">
                           {`{${placeholder.token}}`}
                        </code>
                        {placeholder.aliases.length
                           ? ` (aliases: ${placeholder.aliases.map((alias) => `{${alias}}`).join(", ")})`
                           : ""}
                        : {placeholder.description}
                     </li>
                  ))}
               </ul>
            </details>
         </div>

         <div className="mt-5 grid max-w-sm gap-2">
            <Label
               htmlFor="announcement-channel"
               className="text-sm font-medium text-text-secondary"
            >
               Post to
            </Label>
            {guildOptions.available ? (
               <ChannelCombobox
                  id="announcement-channel"
                  value={draft.channelId}
                  groups={channelGroups}
                  channels={guildOptions.channels}
                  noneLabel={
                     hasDefaultChannel
                        ? `Use default channel${defaultChannelLabel ? ` (${defaultChannelLabel})` : ""}`
                        : "Use default channel"
                  }
                  onChange={(channelId) => onDraftChange({ channelId })}
                  disabled={disabled}
               />
            ) : (
               <Input
                  id="announcement-channel"
                  placeholder="Discord channel ID"
                  value={draft.channelId}
                  disabled={disabled}
                  onChange={(event) =>
                     onDraftChange({ channelId: event.target.value })
                  }
               />
            )}
            <p className="text-[13px] leading-relaxed text-text-muted">
               {channelHint}
            </p>
         </div>

         <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-border-default pt-5">
            <p
               aria-live="polite"
               className={cn(
                  "text-[13px]",
                  dirty ? "text-text-brand" : "text-text-muted"
               )}
            >
               {dirty ? "Unsaved changes" : "All changes saved"}
            </p>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
               <Button
                  type="button"
                  variant="ghost"
                  onClick={onReset}
                  disabled={disabled}
                  className="min-h-11 flex-1 sm:min-h-10 sm:flex-none"
               >
                  Reset to default
               </Button>
               <Button
                  type="button"
                  onClick={onSave}
                  disabled={disabled}
                  className="min-h-11 flex-1 sm:min-h-10 sm:flex-none"
               >
                  {saving ? "Saving…" : "Save changes"}
               </Button>
            </div>
         </div>
      </section>
   );
}

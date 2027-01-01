"use client";

import * as React from "react";
import {
   ANNOUNCEMENT_ACCOUNTABILITY_CHANNEL_ID,
   ANNOUNCEMENT_DAILY_TODO_CHANNEL_ID,
   ANNOUNCEMENT_WEEKLY_TODO_CHANNEL_ID,
} from "@holdmetoit/discord/announcement";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { SaveAnnouncementSetupInput } from "../domain/announcement.schema";
import type { AnnouncementGuildOptions } from "../domain/announcement.types";
import { ChannelCombobox, type ChannelGroup } from "./guild-comboboxes";

export function SettingsPanel({
   guildOptions,
   channelId,
   channelGroups,
   saving,
   onSave,
}: {
   guildOptions: AnnouncementGuildOptions;
   channelId: string | null;
   channelGroups: ChannelGroup[];
   saving: boolean;
   onSave: (input: SaveAnnouncementSetupInput) => Promise<boolean>;
}) {
   const [localChannelId, setLocalChannelId] = React.useState(channelId ?? "");
   const [dirty, setDirty] = React.useState(false);

   React.useEffect(() => {
      setLocalChannelId(channelId ?? "");
      setDirty(false);
   }, [channelId]);

   const handleSave = async () => {
      const ok = await onSave({ channelId: localChannelId || null });
      if (ok) setDirty(false);
   };

   return (
      <div className="mt-5 max-w-4xl">
         <div className="rounded-2xl border border-border-default bg-surface-primary p-5 sm:p-7">
            <h2 className="font-display text-xl font-semibold tracking-tight text-text-primary">
               Settings
            </h2>
            <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-text-muted">
               Choose where announcements post when a message doesn't choose its
               own channel.
            </p>

            <div className="mt-5 border-t border-border-default pt-5">
               <h3 className="text-sm font-semibold text-text-primary">
                  Default channel
               </h3>
               <p className="mt-1 text-[13px] leading-relaxed text-text-muted">
                  Used when a message doesn't choose a different channel.
               </p>
               <div className="mt-3 grid max-w-sm gap-2">
                  <Label
                     htmlFor="announcement-default-channel"
                     className="text-sm font-medium text-text-secondary"
                  >
                     Where announcements post
                  </Label>
                  {guildOptions.available ? (
                     <ChannelCombobox
                        id="announcement-default-channel"
                        value={localChannelId}
                        groups={channelGroups}
                        channels={guildOptions.channels}
                        noneLabel="Not set"
                        onChange={(nextChannelId) => {
                           setLocalChannelId(nextChannelId);
                           setDirty(true);
                        }}
                        disabled={saving}
                     />
                  ) : (
                     <Input
                        id="announcement-default-channel"
                        placeholder="Discord channel ID"
                        value={localChannelId}
                        disabled={saving}
                        onChange={(event) => {
                           setLocalChannelId(event.target.value);
                           setDirty(true);
                        }}
                     />
                  )}
               </div>
            </div>

            <details className="mt-5 border-t border-border-default pt-3">
               <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-text-secondary">
                  Technical details
               </summary>
               <dl className="mt-1 grid grid-cols-1 gap-2 text-[13px] text-text-muted sm:grid-cols-[minmax(140px,auto)_minmax(0,1fr)] sm:gap-x-4">
                  <dt>Default channel ID</dt>
                  <dd className="break-all font-mono text-[12px] text-text-secondary">
                     {channelId ?? "Not set"}
                  </dd>
                  <dt>Fixed channel mentions</dt>
                  <dd className="break-all font-mono text-[12px] text-text-secondary">
                     accountability: {ANNOUNCEMENT_ACCOUNTABILITY_CHANNEL_ID} ·
                     weekly to-do: {ANNOUNCEMENT_WEEKLY_TODO_CHANNEL_ID} · daily
                     to-do: {ANNOUNCEMENT_DAILY_TODO_CHANNEL_ID}
                  </dd>
                  {!guildOptions.available && guildOptions.reason ? (
                     <>
                        <dt>Connection details</dt>
                        <dd className="break-all font-mono text-[12px] text-text-secondary">
                           {guildOptions.reason}
                        </dd>
                     </>
                  ) : null}
               </dl>
            </details>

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
                  {saving ? "Saving…" : "Save settings"}
               </Button>
            </div>
         </div>
      </div>
   );
}

"use client";

import { Combobox, type ComboboxGroup } from "@/components/ui/combobox";
import type { AnnouncementGuildChannelOption } from "../domain/announcement.types";

export const NONE_OPTION = "__none__";

export function toSelectValue(id: string | null | undefined): string {
   const trimmed = id?.trim();
   return trimmed ? trimmed : NONE_OPTION;
}

export function fromSelectValue(value: string): string {
   return value === NONE_OPTION ? "" : value;
}

export interface ChannelGroup {
   key: string;
   label: string;
   channels: AnnouncementGuildChannelOption[];
}

export function groupChannels(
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

export function ChannelCombobox({
   id,
   value,
   groups,
   channels,
   noneLabel,
   onChange,
   disabled = false,
}: {
   id: string;
   value: string | null;
   groups: ChannelGroup[];
   channels: AnnouncementGuildChannelOption[];
   noneLabel: string;
   onChange: (value: string) => void;
   disabled?: boolean;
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
         disabled={disabled}
      />
   );
}

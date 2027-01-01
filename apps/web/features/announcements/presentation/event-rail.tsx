"use client";

import * as React from "react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { getAnnouncementEventDisplay } from "../domain/announcement-display";
import { isKindGloballyEnabled } from "../domain/announcement-draft";
import type {
   AnnouncementKindValue,
   AnnouncementTemplateView,
} from "../domain/announcement.types";
import { ANNOUNCEMENT_KINDS } from "../domain/announcement-templates";

export function EventRail({
   activeKind,
   templates,
   reminderLeadHours,
   disabled,
   onSelect,
   onToggle,
}: {
   activeKind: AnnouncementKindValue;
   templates: AnnouncementTemplateView[];
   reminderLeadHours: number;
   disabled: boolean;
   onSelect: (kind: AnnouncementKindValue) => void;
   onToggle: (kind: AnnouncementKindValue, enabled: boolean) => void;
}) {
   return (
      <aside
         className="min-w-0 border-b border-border-default bg-surface-secondary md:row-span-2 md:border-b-0 md:border-r lg:row-span-1"
         aria-label="Announcement events"
      >
         <div className="hidden px-4 pb-2 pt-4 text-sm font-semibold text-text-secondary md:block">
            Events
         </div>
         <ul className="flex gap-2 overflow-x-auto p-2 md:grid md:grid-cols-1 md:gap-0.5 md:overflow-visible">
            {ANNOUNCEMENT_KINDS.map(({ kind }) => {
               const display = getAnnouncementEventDisplay(
                  kind,
                  reminderLeadHours
               );
               const enabled = isKindGloballyEnabled(templates, kind);
               const active = kind === activeKind;
               const switchId = `announcement-event-${kind}`;
               return (
                  <li
                     key={kind}
                     className={cn(
                        "flex min-w-[220px] items-start gap-0.5 rounded-xl border p-0.5 transition-colors md:min-w-0",
                        active
                           ? "border-border-strong bg-surface-elevated"
                           : "border-transparent hover:bg-surface-elevated"
                     )}
                  >
                     <button
                        type="button"
                        onClick={() => onSelect(kind)}
                        aria-current={active ? "true" : undefined}
                        className="flex min-h-11 min-w-0 flex-1 flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
                     >
                        <span
                           className={cn(
                              "text-sm leading-snug",
                              active
                                 ? "font-semibold text-text-primary"
                                 : "font-medium text-text-secondary"
                           )}
                        >
                           {display.label}
                        </span>
                        <span className="text-[13px] leading-snug text-text-muted">
                           {display.timing}
                        </span>
                     </button>
                     <div className="flex w-11 shrink-0 flex-col items-center pt-1">
                        <label
                           htmlFor={switchId}
                           className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg"
                        >
                           <Switch
                              id={switchId}
                              checked={enabled}
                              onCheckedChange={(checked) =>
                                 onToggle(kind, checked)
                              }
                              disabled={disabled}
                              aria-label={`Send ${display.label} announcement`}
                           />
                        </label>
                        <span
                           className="-mt-1.5 text-[11px] leading-none text-text-muted"
                           aria-hidden="true"
                        >
                           {enabled ? "On" : "Off"}
                        </span>
                     </div>
                  </li>
               );
            })}
         </ul>
         <p className="hidden border-t border-border-default px-4 py-3 text-[12px] leading-relaxed text-text-muted md:block">
            On and off switches save right away.
         </p>
      </aside>
   );
}

"use client";

import * as React from "react";
import Image from "next/image";
import { Input } from "@/components/ui/input";
import {
   Popover,
   PopoverAnchor,
   PopoverContent,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type {
   AnnouncementGuildEmojiOption,
   AnnouncementGuildRoleOption,
} from "../domain/announcement.types";
import {
   filterGuildEmojis,
   getEmojiQuery,
   insertEmojiAtQuery,
   type EmojiQuery,
} from "../domain/emoji-autocomplete";
import {
   filterGuildRoles,
   getRoleQuery,
   insertRoleAtQuery,
   roleColorHex,
   type RoleQuery,
} from "../domain/role-autocomplete";

type FieldElement = HTMLInputElement | HTMLTextAreaElement;

type ActiveQuery =
   | {
        kind: "emoji";
        query: EmojiQuery;
        suggestions: AnnouncementGuildEmojiOption[];
     }
   | {
        kind: "role";
        query: RoleQuery;
        suggestions: AnnouncementGuildRoleOption[];
     };

export interface AnnouncementAutocompleteFieldProps {
   id: string;
   value: string;
   onChange: (value: string) => void;
   emojis: AnnouncementGuildEmojiOption[];
   roles: AnnouncementGuildRoleOption[];
   multiline?: boolean;
   rows?: number;
   maxLength?: number;
   placeholder?: string;
   className?: string;
   disabled?: boolean;
   inputRef?: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
}

/**
 * Text field / textarea with inline Discord autocomplete:
 * `:` searches server emojis, `@` searches server roles. Selecting inserts
 * canonical Discord markup (`<:name:id>` / `<a:name:id>` or `<@&roleId>`).
 */
export function AnnouncementAutocompleteField({
   id,
   value,
   onChange,
   emojis,
   roles,
   multiline = false,
   rows,
   maxLength,
   placeholder,
   className,
   disabled = false,
   inputRef,
}: AnnouncementAutocompleteFieldProps) {
   const fieldRef = React.useRef<FieldElement | null>(null);
   const setFieldRef = React.useCallback(
      (node: FieldElement | null) => {
         fieldRef.current = node;
         if (inputRef) inputRef.current = node;
      },
      [inputRef]
   );
   const pendingCaretRef = React.useRef<number | null>(null);
   const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
   const listboxId = React.useId();

   const [active, setActive] = React.useState<ActiveQuery | null>(null);
   const [activeIndex, setActiveIndex] = React.useState(0);

   const resolveActive = React.useCallback(
      (text: string, caret: number): ActiveQuery | null => {
         const emojiQuery = getEmojiQuery(text, caret);
         if (emojiQuery) {
            if (emojis.length === 0) return null;
            return {
               kind: "emoji",
               query: emojiQuery,
               suggestions: filterGuildEmojis(emojis, emojiQuery.query),
            };
         }

         const roleQuery = getRoleQuery(text, caret);
         if (roleQuery) {
            if (roles.length === 0) return null;
            return {
               kind: "role",
               query: roleQuery,
               suggestions: filterGuildRoles(roles, roleQuery.query),
            };
         }

         return null;
      },
      [emojis, roles]
   );

   const suggestions = active?.suggestions ?? [];
   const open = active !== null;
   const safeActiveIndex =
      suggestions.length > 0
         ? Math.min(activeIndex, suggestions.length - 1)
         : 0;

   // Close stale suggestions when the value changes externally (e.g. Load default).
   React.useEffect(() => {
      setActive((current) => {
         if (!current) return current;
         const next = resolveActive(
            value,
            Math.min(current.query.end, value.length)
         );
         return next &&
            next.kind === current.kind &&
            next.query.start === current.query.start &&
            next.query.query === current.query.query
            ? next
            : null;
      });
   }, [value, resolveActive]);

   // Restore focus/caret after inserting markup.
   React.useEffect(() => {
      if (pendingCaretRef.current === null) return;
      const element = fieldRef.current;
      const caret = pendingCaretRef.current;
      pendingCaretRef.current = null;
      if (!element) return;
      element.focus();
      element.setSelectionRange(caret, caret);
   }, [value]);

   React.useEffect(() => {
      if (!open) return;
      itemRefs.current[safeActiveIndex]?.scrollIntoView?.({
         block: "nearest",
      });
   }, [open, safeActiveIndex]);

   const insertSuggestion = (index: number) => {
      if (!active) return;
      const element = fieldRef.current;
      const caret = element?.selectionStart ?? value.length;

      if (active.kind === "emoji") {
         const emoji = active.suggestions[index];
         if (!emoji) return;
         const result = insertEmojiAtQuery(value, caret, emoji);
         pendingCaretRef.current = result.caret;
         onChange(result.value);
      } else {
         const role = active.suggestions[index];
         if (!role) return;
         const result = insertRoleAtQuery(value, caret, role);
         pendingCaretRef.current = result.caret;
         onChange(result.value);
      }

      setActive(null);
      setActiveIndex(0);
   };

   const handleChange = (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
   ) => {
      const nextValue = event.target.value;
      const caret = event.target.selectionStart ?? nextValue.length;
      onChange(nextValue);
      setActive(resolveActive(nextValue, caret));
      setActiveIndex(0);
   };

   const handleKeyDown = (
      event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>
   ) => {
      if (!open) return;

      if (event.key === "ArrowDown") {
         if (suggestions.length === 0) return;
         event.preventDefault();
         setActiveIndex((current) => (current + 1) % suggestions.length);
         return;
      }

      if (event.key === "ArrowUp") {
         if (suggestions.length === 0) return;
         event.preventDefault();
         setActiveIndex(
            (current) => (current - 1 + suggestions.length) % suggestions.length
         );
         return;
      }

      if (event.key === "Enter" || event.key === "Tab") {
         if (suggestions.length === 0) return;
         event.preventDefault();
         insertSuggestion(safeActiveIndex);
         return;
      }

      if (event.key === "Escape") {
         event.preventDefault();
         setActive(null);
      }
   };

   const activeSuggestion = active?.suggestions[safeActiveIndex];
   const fieldProps = {
      ref: setFieldRef,
      id,
      value,
      maxLength,
      placeholder,
      className,
      disabled,
      autoComplete: "off",
      role: "combobox" as const,
      "aria-autocomplete": "list" as const,
      "aria-expanded": open,
      "aria-controls": open ? listboxId : undefined,
      "aria-activedescendant":
         open && activeSuggestion
            ? `${listboxId}-${activeSuggestion.id}`
            : undefined,
      onChange: handleChange,
      onKeyDown: handleKeyDown,
      onBlur: () => setActive(null),
   };

   return (
      <Popover
         open={open}
         onOpenChange={(nextOpen) => {
            if (!nextOpen) setActive(null);
         }}
      >
         <PopoverAnchor asChild>
            {multiline ? (
               <Textarea {...fieldProps} rows={rows} />
            ) : (
               <Input {...fieldProps} />
            )}
         </PopoverAnchor>
         <PopoverContent
            align="start"
            side="bottom"
            sideOffset={4}
            className="w-[min(22rem,calc(100vw-2rem))] p-1"
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            onInteractOutside={(event) => {
               if (event.target === fieldRef.current) return;
               setActive(null);
            }}
            onEscapeKeyDown={() => setActive(null)}
         >
            <div
               id={listboxId}
               role="listbox"
               aria-label={
                  active?.kind === "role" ? "Server roles" : "Server emojis"
               }
               className="max-h-72 overflow-y-auto overscroll-contain"
            >
               {suggestions.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-text-muted">
                     {active?.kind === "role"
                        ? "No matching server roles."
                        : "No matching server emojis."}
                  </p>
               ) : active?.kind === "role" ? (
                  active.suggestions.map((role, index) => {
                     const isActive = index === safeActiveIndex;
                     const color = roleColorHex(role.color);
                     return (
                        <button
                           key={role.id}
                           ref={(node) => {
                              itemRefs.current[index] = node;
                           }}
                           id={`${listboxId}-${role.id}`}
                           type="button"
                           role="option"
                           aria-selected={isActive}
                           tabIndex={-1}
                           className={cn(
                              "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] outline-none",
                              isActive
                                 ? "bg-dropdown-hover text-text-primary"
                                 : "text-text-secondary hover:bg-dropdown-hover hover:text-text-primary"
                           )}
                           onMouseEnter={() => setActiveIndex(index)}
                           onMouseDown={(event) => event.preventDefault()}
                           onClick={() => insertSuggestion(index)}
                        >
                           <span
                              aria-hidden="true"
                              className="h-2.5 w-2.5 shrink-0 rounded-full border border-border-strong"
                              style={
                                 color ? { backgroundColor: color } : undefined
                              }
                           />
                           <span className="truncate">@{role.name}</span>
                        </button>
                     );
                  })
               ) : (
                  (active?.suggestions ?? []).map((emoji, index) => {
                     const isActive = index === safeActiveIndex;
                     return (
                        <button
                           key={emoji.id}
                           ref={(node) => {
                              itemRefs.current[index] = node;
                           }}
                           id={`${listboxId}-${emoji.id}`}
                           type="button"
                           role="option"
                           aria-selected={isActive}
                           tabIndex={-1}
                           className={cn(
                              "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] outline-none",
                              isActive
                                 ? "bg-dropdown-hover text-text-primary"
                                 : "text-text-secondary hover:bg-dropdown-hover hover:text-text-primary"
                           )}
                           onMouseEnter={() => setActiveIndex(index)}
                           onMouseDown={(event) => event.preventDefault()}
                           onClick={() => insertSuggestion(index)}
                        >
                           <Image
                              src={`https://cdn.discordapp.com/emojis/${emoji.id}.${emoji.animated ? "gif" : "png"}?size=32`}
                              alt=""
                              width={20}
                              height={20}
                              unoptimized
                              className="h-5 w-5 shrink-0 object-contain"
                           />
                           <span className="truncate">:{emoji.name}:</span>
                        </button>
                     );
                  })
               )}
            </div>
         </PopoverContent>
      </Popover>
   );
}

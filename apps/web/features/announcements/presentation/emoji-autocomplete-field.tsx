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
import type { AnnouncementGuildEmojiOption } from "../domain/announcement.types";
import {
   filterGuildEmojis,
   getEmojiQuery,
   insertEmojiAtQuery,
   type EmojiQuery,
} from "../domain/emoji-autocomplete";

type FieldElement = HTMLInputElement | HTMLTextAreaElement;

export interface EmojiAutocompleteFieldProps {
   id: string;
   value: string;
   onChange: (value: string) => void;
   emojis: AnnouncementGuildEmojiOption[];
   multiline?: boolean;
   rows?: number;
   maxLength?: number;
   placeholder?: string;
   className?: string;
}

/**
 * Text field / textarea with inline Discord server emoji autocomplete.
 * Typing `:` (at start or after whitespace) opens a searchable, scrollable
 * suggestion list; selecting inserts canonical `<:name:id>` markup.
 */
export function EmojiAutocompleteField({
   id,
   value,
   onChange,
   emojis,
   multiline = false,
   rows,
   maxLength,
   placeholder,
   className,
}: EmojiAutocompleteFieldProps) {
   const fieldRef = React.useRef<FieldElement | null>(null);
   const setFieldRef = React.useCallback((node: FieldElement | null) => {
      fieldRef.current = node;
   }, []);
   const pendingCaretRef = React.useRef<number | null>(null);
   const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
   const listboxId = React.useId();

   const [query, setQuery] = React.useState<EmojiQuery | null>(null);
   const [activeIndex, setActiveIndex] = React.useState(0);

   const suggestions = React.useMemo(
      () => (query ? filterGuildEmojis(emojis, query.query) : []),
      [emojis, query]
   );
   const open = query !== null && emojis.length > 0;
   const safeActiveIndex =
      suggestions.length > 0
         ? Math.min(activeIndex, suggestions.length - 1)
         : 0;

   // Close stale suggestions when the value changes externally (e.g. Load default).
   React.useEffect(() => {
      setQuery((current) => {
         if (!current) return current;
         const next = getEmojiQuery(value, Math.min(current.end, value.length));
         return next &&
            next.start === current.start &&
            next.query === current.query
            ? next
            : null;
      });
   }, [value]);

   // Restore focus/caret after inserting an emoji.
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

   const selectEmoji = (emoji: AnnouncementGuildEmojiOption) => {
      const element = fieldRef.current;
      const caret = element?.selectionStart ?? value.length;
      const result = insertEmojiAtQuery(value, caret, emoji);
      pendingCaretRef.current = result.caret;
      onChange(result.value);
      setQuery(null);
      setActiveIndex(0);
   };

   const handleChange = (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
   ) => {
      const nextValue = event.target.value;
      const caret = event.target.selectionStart ?? nextValue.length;
      onChange(nextValue);
      setQuery(getEmojiQuery(nextValue, caret));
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
         const active = suggestions[safeActiveIndex] ?? suggestions[0];
         if (active) selectEmoji(active);
         return;
      }

      if (event.key === "Escape") {
         event.preventDefault();
         setQuery(null);
      }
   };

   const fieldProps = {
      ref: setFieldRef,
      id,
      value,
      maxLength,
      placeholder,
      className,
      autoComplete: "off",
      role: "combobox" as const,
      "aria-autocomplete": "list" as const,
      "aria-expanded": open,
      "aria-controls": open ? listboxId : undefined,
      "aria-activedescendant":
         open && suggestions[safeActiveIndex]
            ? `${listboxId}-${suggestions[safeActiveIndex]!.id}`
            : undefined,
      onChange: handleChange,
      onKeyDown: handleKeyDown,
      onBlur: () => setQuery(null),
   };

   return (
      <Popover
         open={open}
         onOpenChange={(nextOpen) => {
            if (!nextOpen) setQuery(null);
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
               setQuery(null);
            }}
            onEscapeKeyDown={() => setQuery(null)}
         >
            <div
               id={listboxId}
               role="listbox"
               aria-label="Server emojis"
               className="max-h-64 overflow-y-auto overscroll-contain"
            >
               {suggestions.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-text-tertiary">
                     No matching server emojis.
                  </p>
               ) : (
                  suggestions.map((emoji, index) => {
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
                              "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs outline-none",
                              isActive
                                 ? "bg-dropdown-hover text-white"
                                 : "text-text-secondary hover:bg-dropdown-hover hover:text-white"
                           )}
                           onMouseEnter={() => setActiveIndex(index)}
                           onMouseDown={(event) => event.preventDefault()}
                           onClick={() => selectEmoji(emoji)}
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

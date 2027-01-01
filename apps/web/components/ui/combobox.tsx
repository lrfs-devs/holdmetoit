"use client";

import * as React from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import {
   Command,
   CommandEmpty,
   CommandGroup,
   CommandInput,
   CommandItem,
   CommandList,
} from "@/components/ui/command";
import {
   Popover,
   PopoverContent,
   PopoverTrigger,
} from "@/components/ui/popover";

export interface ComboboxOption {
   value: string;
   label: string;
   searchText?: string;
}

export interface ComboboxGroup {
   label: string | null;
   options: ComboboxOption[];
}

export interface ComboboxProps {
   id?: string;
   value: string;
   onValueChange: (value: string) => void;
   groups: ComboboxGroup[];
   placeholder?: string;
   searchPlaceholder?: string;
   emptyMessage?: string;
   disabled?: boolean;
   className?: string;
   contentClassName?: string;
}

/**
 * Shadcn-style searchable combobox built from Popover + Command (cmdk),
 * with a bounded scrollable list so long role/channel lists stay compact.
 */
export function Combobox({
   id,
   value,
   onValueChange,
   groups,
   placeholder = "Select an option",
   searchPlaceholder = "Search...",
   emptyMessage = "No results found.",
   disabled = false,
   className,
   contentClassName,
}: ComboboxProps) {
   const [open, setOpen] = React.useState(false);
   const listboxId = React.useId();
   const options = React.useMemo(
      () => groups.flatMap((group) => group.options),
      [groups]
   );
   const selected = options.find((option) => option.value === value);

   return (
      <Popover open={open} onOpenChange={setOpen}>
         <PopoverTrigger asChild>
            <button
               id={id}
               type="button"
               role="combobox"
               aria-controls={listboxId}
               aria-expanded={open}
               aria-haspopup="listbox"
               disabled={disabled}
               className={cn(
                  "flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-input-field-border bg-input-field-bg px-3.5 py-2 text-left text-sm text-input-field-text shadow-inner outline-none transition-colors focus:border-input-field-focus/60 focus:bg-input-field-bg disabled:cursor-not-allowed disabled:opacity-50",
                  className
               )}
            >
               <span
                  className={cn(
                     "line-clamp-1",
                     !selected && "text-input-field-placeholder"
                  )}
               >
                  {selected?.label ?? placeholder}
               </span>
               <ChevronsUpDown className="h-4 w-4 shrink-0 text-text-tertiary" />
            </button>
         </PopoverTrigger>
         <PopoverContent
            align="start"
            className={cn(
               "w-[var(--radix-popover-trigger-width)] p-0",
               contentClassName
            )}
         >
            <Command>
               <CommandInput placeholder={searchPlaceholder} autoFocus />
               <CommandList
                  id={listboxId}
                  className="max-h-72 overscroll-contain"
               >
                  <CommandEmpty>{emptyMessage}</CommandEmpty>
                  {groups.map((group, index) => (
                     <CommandGroup
                        key={group.label ?? `group-${index}`}
                        heading={group.label ?? undefined}
                     >
                        {group.options.map((option) => {
                           const isSelected = option.value === value;
                           return (
                              <CommandItem
                                 key={option.value}
                                 value={
                                    option.searchText ??
                                    `${option.label} ${option.value}`
                                 }
                                 onSelect={() => {
                                    onValueChange(option.value);
                                    setOpen(false);
                                 }}
                              >
                                 <Check
                                    className={cn(
                                       "h-4 w-4 shrink-0",
                                       isSelected ? "opacity-100" : "opacity-0"
                                    )}
                                 />
                                 <span className="truncate">
                                    {option.label}
                                 </span>
                              </CommandItem>
                           );
                        })}
                     </CommandGroup>
                  ))}
               </CommandList>
            </Command>
         </PopoverContent>
      </Popover>
   );
}

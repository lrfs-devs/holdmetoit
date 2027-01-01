"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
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
import { ANNOUNCEMENT_PLACEHOLDERS } from "../domain/announcement-templates";

export function VariablePicker({
   onInsert,
   disabled = false,
}: {
   onInsert: (token: string) => void;
   disabled?: boolean;
}) {
   const [open, setOpen] = React.useState(false);

   const groups = React.useMemo(() => {
      const map = new Map<
         string,
         Array<(typeof ANNOUNCEMENT_PLACEHOLDERS)[number]>
      >();
      for (const placeholder of ANNOUNCEMENT_PLACEHOLDERS) {
         const existing = map.get(placeholder.group);
         if (existing) existing.push(placeholder);
         else map.set(placeholder.group, [placeholder]);
      }
      return [...map.entries()];
   }, []);

   return (
      <Popover open={open} onOpenChange={setOpen}>
         <PopoverTrigger asChild>
            <Button
               type="button"
               variant="ghost"
               size="sm"
               disabled={disabled}
               aria-expanded={open}
            >
               Insert variable
            </Button>
         </PopoverTrigger>
         <PopoverContent
            align="end"
            className="w-[min(21rem,calc(100vw-2rem))] p-0"
         >
            <Command>
               <CommandInput placeholder="Search variables..." autoFocus />
               <CommandList className="max-h-72">
                  <CommandEmpty>No variables match.</CommandEmpty>
                  {groups.map(([group, placeholders]) => (
                     <CommandGroup key={group} heading={group}>
                        {placeholders.map((placeholder) => (
                           <CommandItem
                              key={placeholder.token}
                              value={`${placeholder.token} ${placeholder.description} ${placeholder.aliases.join(" ")}`}
                              onSelect={() => {
                                 onInsert(`{${placeholder.token}}`);
                                 setOpen(false);
                              }}
                              className="justify-between gap-3"
                           >
                              <span className="min-w-0 truncate text-text-secondary">
                                 {placeholder.description}
                              </span>
                              <code className="shrink-0 font-mono text-[12px] text-text-brand">
                                 {`{${placeholder.token}}`}
                              </code>
                           </CommandItem>
                        ))}
                     </CommandGroup>
                  ))}
               </CommandList>
            </Command>
         </PopoverContent>
      </Popover>
   );
}

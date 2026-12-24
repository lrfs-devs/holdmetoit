"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { useState, type ComponentType } from "react";
import { Play } from "lucide-react";
import { useWrappedAudio } from "./use-wrapped-audio";
import type { Props, Sound } from "./yearly-wrapped-player";
import styles from "./player.module.css";
export function StoryDialog({
   Story,
   ...props
}: Props & { Story: ComponentType<Props & Sound> }) {
   const audio = useWrappedAudio();
   const [open, setOpen] = useState(false);
   return (
      <Dialog.Root
         open={open}
         onOpenChange={(value) => {
            if (value) audio.launch();
            else audio.close();
            setOpen(value);
         }}
      >
         <Dialog.Trigger className={styles.launch}>
            <Play size={18} />
            Play your {props.year} Wrapped
         </Dialog.Trigger>
         {open && (
            <Dialog.Portal>
               <Dialog.Overlay className={styles.overlay}>
                  <Dialog.Content
                     data-yearly-wrapped=""
                     data-private="true"
                     className={styles.dialog}
                     // A near miss below the controls must not discard playback.
                     onPointerDownOutside={(event) => event.preventDefault()}
                     aria-describedby={undefined}
                  >
                     <Dialog.Title className="sr-only">
                        Your {props.year} Wrapped
                     </Dialog.Title>
                     <Story
                        {...props}
                        audio={audio}
                        onEvent={(event) => {
                           audio.event(event);
                           props.onEvent?.(event);
                        }}
                     />
                  </Dialog.Content>
               </Dialog.Overlay>
            </Dialog.Portal>
         )}
      </Dialog.Root>
   );
}

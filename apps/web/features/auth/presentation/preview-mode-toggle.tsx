"use client";

import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { toggleParticipantPreviewAction } from "@/features/auth/api/preview-mode.actions";
import { isParticipantPreviewHotkey } from "@/features/auth/domain/preview-mode";

export function PreviewModeToggle({
   isActualAdmin,
   isPreviewActive,
}: {
   isActualAdmin: boolean;
   isPreviewActive: boolean;
}) {
   const router = useRouter();
   const [pending, startTransition] = useTransition();
   const [ready, setReady] = useState(false);
   const [failed, setFailed] = useState(false);

   const toggle = useCallback(() => {
      if (!isActualAdmin || pending) return;
      setFailed(false);
      startTransition(async () => {
         try {
            const result =
               await toggleParticipantPreviewAction(!isPreviewActive);
            if (!result.ok) {
               setFailed(true);
               return;
            }
            const url = new URL(window.location.href);
            if (url.searchParams.get("as") === "participant") {
               url.searchParams.delete("as");
               router.replace(url.pathname + url.search + url.hash);
            } else {
               router.refresh();
            }
         } catch {
            setFailed(true);
         }
      });
   }, [isActualAdmin, isPreviewActive, pending, router]);

   useEffect(() => {
      if (!isActualAdmin) return;
      const handleKeyDown = (event: KeyboardEvent) => {
         if (isParticipantPreviewHotkey(event)) {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) toggle();
         }
      };
      window.addEventListener("keydown", handleKeyDown);
      // Server-rendered controls must wait for the shortcut and click handlers.
      setReady(true);
      return () => window.removeEventListener("keydown", handleKeyDown);
   }, [isActualAdmin, toggle]);

   if (!isActualAdmin) return null;
   const Icon = pending ? LoaderCircle : isPreviewActive ? EyeOff : Eye;
   const label = isPreviewActive
      ? "Exit participant view"
      : "Switch to participant view";
   return (
      <div className="relative">
         <button
            type="button"
            onClick={toggle}
            disabled={!ready || pending}
            aria-label={label}
            aria-keyshortcuts="Control+Shift+U Meta+Shift+U"
            title={label + " (Ctrl/Cmd + Shift + U)"}
            className="inline-flex h-10 min-w-10 items-center justify-center gap-2 rounded-lg border border-border-default px-2 text-xs font-medium text-nav-text hover:text-nav-active disabled:opacity-60 aria-[pressed=true]:border-brand-1 aria-[pressed=true]:text-brand-1"
            aria-pressed={isPreviewActive}
         >
            <Icon
               aria-hidden="true"
               size={16}
               className={pending ? "animate-spin" : undefined}
            />
            <span className="hidden lg:inline">
               {isPreviewActive ? "Exit preview" : "Participant view"}
            </span>
         </button>
         {failed && (
            <p
               role="alert"
               className="absolute top-full right-0 mt-2 w-44 rounded-lg border border-border-default bg-nav-bg p-3 text-xs text-text-primary shadow-lg"
            >
               Couldn’t switch views. Try again or reload the page.
            </p>
         )}
      </div>
   );
}

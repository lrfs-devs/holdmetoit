"use client";

import { toast } from "sonner";

const activeToasts = new Map<string, string | number>();

export function registerAutoTeamAnnouncementToast(
   challengeId: string,
   toastId: string | number
): void {
   activeToasts.set(challengeId, toastId);
}

export function getAutoTeamAnnouncementToast(
   challengeId: string
): string | number | undefined {
   return activeToasts.get(challengeId);
}

export function untrackAutoTeamAnnouncementToast(
   challengeId: string,
   toastId?: string | number
): void {
   if (toastId === undefined || activeToasts.get(challengeId) === toastId) {
      activeToasts.delete(challengeId);
   }
}

export function dismissAutoTeamAnnouncementToastById(
   challengeId: string,
   toastId: string | number
): void {
   untrackAutoTeamAnnouncementToast(challengeId, toastId);
   toast.dismiss(toastId);
}

export function dismissAutoTeamAnnouncementToast(challengeId: string): void {
   const toastId = activeToasts.get(challengeId);
   if (toastId === undefined) return;
   activeToasts.delete(challengeId);
   toast.dismiss(toastId);
}

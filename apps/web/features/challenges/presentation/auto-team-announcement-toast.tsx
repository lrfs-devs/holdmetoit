"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Users2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
   acceptTeamFormationAnnouncementAction,
   declineTeamFormationAnnouncementAction,
} from "@/features/challenges/api/auto-team.actions";
import {
   dismissAutoTeamAnnouncementToastById,
   getAutoTeamAnnouncementToast,
   registerAutoTeamAnnouncementToast,
   untrackAutoTeamAnnouncementToast,
} from "./auto-team-announcement-toast-state";

export { dismissAutoTeamAnnouncementToast } from "./auto-team-announcement-toast-state";

export interface AutoTeamAnnouncementToastInput {
   challengeId: string;
   acceptReadyAt: string;
   remainingMs?: number;
}

function dismissToast(challengeId: string, toastId: string | number): void {
   dismissAutoTeamAnnouncementToastById(challengeId, toastId);
}

function formatCountdown(seconds: number): string {
   const safe = Math.max(0, Math.ceil(seconds));
   const minutes = Math.floor(safe / 60);
   const secs = safe % 60;
   return `${minutes}:${String(secs).padStart(2, "0")}`;
}

function AutoTeamAnnouncementToast({
   toastId,
   challengeId,
   acceptReadyAt,
   remainingMs = 0,
}: {
   toastId: string | number;
   challengeId: string;
   acceptReadyAt: string;
   remainingMs?: number;
}) {
   const router = useRouter();
   const deadlineMs = React.useMemo(() => {
      const parsed = new Date(acceptReadyAt).getTime();
      if (Number.isFinite(parsed)) return parsed;
      return Date.now() + Math.max(0, remainingMs);
   }, [acceptReadyAt, remainingMs]);
   const initialRemainingSeconds = () =>
      Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
   const [remainingSeconds, setRemainingSeconds] = React.useState(
      initialRemainingSeconds
   );
   const [phase, setPhase] = React.useState<"countdown" | "sending">(() =>
      initialRemainingSeconds() > 0 ? "countdown" : "sending"
   );
   const [pendingAction, setPendingAction] = React.useState<
      "accept" | "decline" | null
   >(null);
   const [error, setError] = React.useState<string | null>(null);

   React.useEffect(() => {
      if (phase === "sending") {
         const timer = window.setTimeout(() => {
            dismissToast(challengeId, toastId);
         }, 1500);
         return () => window.clearTimeout(timer);
      }

      const tick = () => {
         const seconds = Math.max(
            0,
            Math.ceil((deadlineMs - Date.now()) / 1000)
         );
         setRemainingSeconds(seconds);
         if (Date.now() >= deadlineMs) {
            setPhase("sending");
         }
      };

      tick();
      if (Date.now() >= deadlineMs) return;
      const interval = window.setInterval(tick, 250);
      return () => window.clearInterval(interval);
   }, [phase, deadlineMs, challengeId, toastId]);

   const handleAccept = async () => {
      if (pendingAction || phase === "sending") return;
      setError(null);
      setPendingAction("accept");
      try {
         const result = await acceptTeamFormationAnnouncementAction({
            challengeId,
         });
         if (!result.ok) {
            if (
               result.code === "NOT_FOUND" ||
               result.code === "ROSTER_INCOMPLETE"
            ) {
               dismissToast(challengeId, toastId);
               return;
            }
            setError(result.message);
            return;
         }
         dismissToast(challengeId, toastId);
         router.refresh();
      } catch {
         setError("Could not accept the announcement. Try again.");
      } finally {
         setPendingAction(null);
      }
   };

   const handleDecline = async () => {
      if (pendingAction || phase === "sending") return;
      setError(null);
      setPendingAction("decline");
      try {
         const result = await declineTeamFormationAnnouncementAction({
            challengeId,
         });
         if (!result.ok) {
            setError(result.message);
            return;
         }
         dismissToast(challengeId, toastId);
         router.refresh();
      } catch {
         setError("Could not decline the announcement. Try again.");
      } finally {
         setPendingAction(null);
      }
   };

   const countdownLabel = formatCountdown(remainingSeconds);
   const isBusy = pendingAction !== null;

   return (
      <div
         data-testid="auto-team-announcement-toast-card"
         className="auto-team-announcement-toast-card w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-border-default bg-surface-primary p-4 text-text-primary shadow-2xl"
      >
         <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border-default bg-surface-nested text-icon-secondary">
               <Users2 aria-hidden="true" className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
               <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold text-text-primary">
                     Teams formed
                  </p>
                  {phase === "countdown" ? (
                     <span
                        data-testid="auto-team-announcement-toast-countdown"
                        className="font-mono text-lg font-semibold tabular-nums text-text-primary"
                        suppressHydrationWarning
                     >
                        {countdownLabel}
                     </span>
                  ) : (
                     <Loader2
                        aria-hidden="true"
                        className="h-4 w-4 animate-spin text-text-secondary"
                     />
                  )}
               </div>
               <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                  {phase === "sending"
                     ? "Sending the team formation announcement…"
                     : "Team formation announcement sends when the countdown ends unless you accept or decline."}
               </p>
               {error ? (
                  <p
                     role="alert"
                     className="mt-2 text-xs text-feedback-error-text"
                  >
                     {error}
                  </p>
               ) : null}
               {phase === "countdown" ? (
                  <div className="mt-3 flex items-center gap-2">
                     <Button
                        type="button"
                        data-testid="auto-team-announcement-toast-accept"
                        onClick={() => void handleAccept()}
                        disabled={isBusy}
                        className="min-h-9 flex-1"
                     >
                        {pendingAction === "accept" ? "Accepting…" : "Accept"}
                     </Button>
                     <Button
                        type="button"
                        variant="outline"
                        data-testid="auto-team-announcement-toast-decline"
                        onClick={() => void handleDecline()}
                        disabled={isBusy}
                        className="min-h-9 flex-1"
                     >
                        {pendingAction === "decline" ? "Declining…" : "Decline"}
                     </Button>
                  </div>
               ) : null}
            </div>
         </div>
      </div>
   );
}

export function showAutoTeamAnnouncementToast(
   input: AutoTeamAnnouncementToastInput
): string | number {
   const previousToastId = getAutoTeamAnnouncementToast(input.challengeId);
   if (previousToastId !== undefined) {
      dismissAutoTeamAnnouncementToastById(input.challengeId, previousToastId);
   }

   let toastId: string | number = "";
   toastId = toast.custom(
      (id) => (
         <AutoTeamAnnouncementToast
            toastId={id}
            challengeId={input.challengeId}
            acceptReadyAt={input.acceptReadyAt}
            remainingMs={input.remainingMs}
         />
      ),
      {
         position: "top-right",
         duration: Infinity,
         dismissible: false,
         testId: "auto-team-announcement-toast",
         onDismiss: () => {
            untrackAutoTeamAnnouncementToast(input.challengeId, toastId);
         },
      }
   );
   registerAutoTeamAnnouncementToast(input.challengeId, toastId);
   return toastId;
}

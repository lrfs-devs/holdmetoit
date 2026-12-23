"use client";

import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
   captureLogRocketException,
   trackLogRocketEvent,
} from "@/core/observability/logrocket";
import { enrollInChallengeAction } from "@/features/challenges/api/enroll-participant.actions";
import {
   parseWeeklyTargetHoursToSeconds,
   validateWeeklyTargetSeconds,
} from "@/features/challenges/domain/target-hours.validation";
import {
   decomposeSecondsToParts,
   formatSecondsToClock,
   MAX_WEEKLY_TARGET_SECONDS,
   MIN_WEEKLY_TARGET_SECONDS,
} from "@/features/study-logs/domain/duration";

export interface EnrollmentModalProps {
   challengeId: string;
   challengeTitle: string;
   format?: "TEAM_VS_TEAM" | "DUOS" | "SOLOS";
   teams?: Array<{
      id: string;
      name: string;
      color: string | null;
      iconEmoji: string | null;
   }>;
   isOpen?: boolean;
   onOpenChange?: (open: boolean) => void;
   showTrigger?: boolean;
   minTargetSeconds?: number;
   maxTargetSeconds?: number;
   onSuccess?: () => void;
}

export type JoinChallengeModalProps = EnrollmentModalProps;

/** Renders the participant enrollment and target declaration modal. */
export function EnrollmentModal({
   challengeId,
   challengeTitle,
   isOpen: controlledIsOpen,
   onOpenChange,
   showTrigger = true,
   minTargetSeconds = MIN_WEEKLY_TARGET_SECONDS,
   maxTargetSeconds = MAX_WEEKLY_TARGET_SECONDS,
   onSuccess,
}: EnrollmentModalProps) {
   const [internalIsOpen, setInternalIsOpen] = useState(false);
   const isOpen =
      controlledIsOpen !== undefined ? controlledIsOpen : internalIsOpen;
   const setIsOpen = (open: boolean) => {
      setInternalIsOpen(open);
      onOpenChange?.(open);
   };
   const [hours, setHours] = useState<string>("35");
   const [leaveDays, setLeaveDays] = useState<string>("");
   const [errorMsg, setErrorMsg] = useState<string | null>(null);
   const [isPending, startTransition] = useTransition();

   const enteredTargetSeconds = parseWeeklyTargetHoursToSeconds(hours);
   const targetPreview =
      enteredTargetSeconds === null
         ? null
         : formatSecondsToClock(enteredTargetSeconds);

   const handleEnroll = (e: React.FormEvent) => {
      e.preventDefault();

      if (enteredTargetSeconds === null) {
         setErrorMsg("Enter a valid decimal number of hours, such as 24.5.");
         return;
      }

      const targetValidation = validateWeeklyTargetSeconds(
         enteredTargetSeconds,
         { minSeconds: minTargetSeconds, maxSeconds: maxTargetSeconds }
      );
      if (!targetValidation.ok) {
         setErrorMsg(targetValidation.message);
         return;
      }

      const targetParts = decomposeSecondsToParts(enteredTargetSeconds);
      const l = leaveDays.trim() !== "" ? parseInt(leaveDays, 10) : 0;
      if (isNaN(l) || l < 0 || l > 30) {
         setErrorMsg("Please enter a valid number of leave days (0–30).");
         return;
      }

      setErrorMsg(null);
      startTransition(async () => {
         try {
            const res = await enrollInChallengeAction({
               challengeId,
               teamId: undefined,
               hours: targetParts.hours,
               minutes: targetParts.minutes,
               seconds: targetParts.seconds,
               leaveDays: l,
            });

            if (!res.ok) {
               setErrorMsg(res.message);
               return;
            }

            trackLogRocketEvent("ChallengeEnrolled", {
               challengeId,
               hours: enteredTargetSeconds / 3_600,
               targetSeconds: enteredTargetSeconds,
               leaveDays: l,
            });
            setIsOpen(false);
            onSuccess?.();
         } catch (error) {
            captureLogRocketException(error, {
               tags: { action: "enroll-challenge" },
               extra: { challengeId },
            });
            setErrorMsg(
               "Could not enroll in this challenge. Please try again."
            );
         }
      });
   };

   return (
      <>
         {showTrigger && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-2xl border border-border-default bg-surface-primary p-4 text-xs shadow-lg">
               <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-nested text-white border border-border-strong">
                     <Sparkles className="h-5 w-5" />
                  </div>
                  <div>
                     <p className="font-bold text-sm text-white">
                        Join {challengeTitle}
                     </p>
                     <p className="text-meta text-text-tertiary">
                        Declare your target study hours and expected leaves
                        before kickoff.
                     </p>
                  </div>
               </div>

               <Button
                  onClick={() => setIsOpen(true)}
                  className="min-h-[40px] px-5 font-bold bg-white text-text-inverse hover:bg-white/90 rounded-full"
               >
                  <span>Enroll Now</span>
               </Button>
            </div>
         )}

         <Dialog open={isOpen} onOpenChange={setIsOpen}>
            <DialogContent className="max-w-sm sm:max-w-md rounded-[28px] border-border-strong bg-surface-nested p-7 sm:p-8 space-y-6">
               <DialogTitle className="sr-only">
                  Enroll in {challengeTitle}
               </DialogTitle>
               <form onSubmit={handleEnroll} className="space-y-6">
                  <div className="space-y-3">
                     <Label
                        htmlFor="enrollment-target-hours"
                        className="block text-xl font-bold text-white tracking-tight"
                     >
                        So how many hours can you put in?
                     </Label>
                     <Input
                        id="enrollment-target-hours"
                        type="text"
                        inputMode="decimal"
                        maxLength={24}
                        value={hours}
                        onChange={(e) => {
                           setHours(e.target.value);
                           setErrorMsg(null);
                        }}
                        placeholder="e.g. 24.5"
                        required
                        aria-describedby="enrollment-target-hours-hint"
                        className="h-12 min-h-0 rounded-full border-border-strong bg-input-bg px-5 text-white placeholder:text-text-tertiary text-sm focus:border-white focus:bg-input-bg"
                     />
                     <p
                        id="enrollment-target-hours-hint"
                        className="text-meta text-text-tertiary"
                     >
                        Decimal hours are supported (24.5 = 24:30:00). Allowed
                        range: {formatSecondsToClock(minTargetSeconds)}–
                        {formatSecondsToClock(maxTargetSeconds)}.
                     </p>
                     {targetPreview && (
                        <p
                           aria-live="polite"
                           className="text-meta text-text-secondary"
                        >
                           Target preview:{" "}
                           <span className="font-mono tabular-nums">
                              {targetPreview}
                           </span>
                        </p>
                     )}
                  </div>

                  <div className="space-y-3">
                     <Label
                        htmlFor="enrollment-leave-days"
                        className="block text-xl font-bold text-white tracking-tight"
                     >
                        How many leaves you might take
                     </Label>
                     <Input
                        id="enrollment-leave-days"
                        type="number"
                        min={0}
                        max={3}
                        value={leaveDays}
                        onChange={(e) => setLeaveDays(e.target.value)}
                        placeholder="Enter days..."
                        className="h-12 min-h-0 rounded-full border-border-strong bg-input-bg px-5 text-white placeholder:text-text-tertiary text-sm focus:border-white focus:bg-input-bg"
                     />
                  </div>

                  {errorMsg && (
                     <div className="rounded-xl border border-feedback-error/40 bg-feedback-error-bg/30 p-3 text-xs text-feedback-error-text">
                        {errorMsg}
                     </div>
                  )}

                  <div className="flex items-center justify-between pt-2">
                     <button
                        type="button"
                        onClick={() => setIsOpen(false)}
                        disabled={isPending}
                        className="h-11 px-8 rounded-full bg-input-bg hover:bg-input-bg text-sm font-semibold text-white transition-colors"
                     >
                        Cancel
                     </button>
                     <button
                        type="submit"
                        disabled={isPending}
                        className="h-11 px-8 rounded-full bg-white hover:bg-white/90 text-sm font-bold text-black transition-colors disabled:opacity-50"
                     >
                        {isPending ? "Submitting..." : "Submit"}
                     </button>
                  </div>
               </form>
            </DialogContent>
         </Dialog>
      </>
   );
}

export const JoinChallengeModal = EnrollmentModal;

"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Users2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
   Dialog,
   DialogContent,
   DialogDescription,
   DialogFooter,
   DialogHeader,
   DialogTitle,
} from "@/components/ui/dialog";
import {
   applyAutoTeamPresetAction,
   getAutoTeamPresetsAction,
} from "@/features/challenges/api/auto-team.actions";
import type {
   AutoTeamCandidateInput,
   AutoTeamPreset,
} from "@/features/challenges/domain/auto-team-creation";

interface AutoTeamModalProps {
   challengeId: string;
   isOpen: boolean;
   onOpenChange: (open: boolean) => void;
}

function participantName(
   participantId: string,
   candidates: AutoTeamCandidateInput[]
): string {
   return (
      candidates.find((candidate) => candidate.participantId === participantId)
         ?.name ?? participantId
   );
}

function describePreset(
   preset: AutoTeamPreset,
   candidates: AutoTeamCandidateInput[]
): string {
   return preset.assignments
      .map((assignment) => {
         if (assignment.kind === "team") {
            const members = assignment.participantIds
               .map((participantId) =>
                  participantName(participantId, candidates)
               )
               .join(", ");
            return `${assignment.teamName}: ${members}`;
         }
         const [first, second] = assignment.participantIds;
         return `${assignment.teamName} (${participantName(first, candidates)} + ${participantName(second, candidates)})`;
      })
      .join(" | ");
}

/** Admin dialog that lists auto team creation presets and applies a selection. */
export function AutoTeamModal({
   challengeId,
   isOpen,
   onOpenChange,
}: AutoTeamModalProps) {
   const router = useRouter();
   const [presets, setPresets] = useState<AutoTeamPreset[]>([]);
   const [candidates, setCandidates] = useState<AutoTeamCandidateInput[]>([]);
   const [isLoading, setIsLoading] = useState(false);
   const [errorMsg, setErrorMsg] = useState<string | null>(null);
   const [selectedPresetIndex, setSelectedPresetIndex] = useState<
      number | null
   >(null);
   const [isPending, startTransition] = useTransition();

   useEffect(() => {
      if (!isOpen) {
         return;
      }
      let cancelled = false;
      setIsLoading(true);
      setErrorMsg(null);

      getAutoTeamPresetsAction({ challengeId })
         .then((result) => {
            if (cancelled) return;
            if (!result.ok || !result.data) {
               setErrorMsg(
                  result.ok ? "No presets available." : result.message
               );
               setPresets([]);
               setIsLoading(false);
               return;
            }
            setPresets(result.data.presets);
            setCandidates(result.data.candidates);
            setSelectedPresetIndex(null);
            setIsLoading(false);
         })
         .catch(() => {
            if (cancelled) return;
            setErrorMsg("Could not load auto team presets.");
            setPresets([]);
            setIsLoading(false);
         });

      return () => {
         cancelled = true;
      };
   }, [isOpen, challengeId]);

   const handleOpenChange = (open: boolean) => {
      if (isPending) return;
      onOpenChange(open);
   };

   const handleApply = () => {
      if (selectedPresetIndex == null || isPending) return;
      startTransition(async () => {
         const result = await applyAutoTeamPresetAction({
            challengeId,
            presetIndex: selectedPresetIndex,
         });

         if (!result.ok) {
            setErrorMsg(result.message);
            return;
         }

         onOpenChange(false);
         router.refresh();
      });
   };

   return (
      <Dialog open={isOpen} onOpenChange={handleOpenChange}>
         <DialogContent>
            <DialogHeader>
               <DialogTitle className="flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-border-strong bg-surface-nested text-text-secondary">
                     <Users2 className="h-4 w-4" />
                  </span>
                  Auto Create Teams
               </DialogTitle>
               <DialogDescription>
                  Pick a preset roster. You can still adjust assignments
                  afterwards using the roster editor.
               </DialogDescription>
            </DialogHeader>

            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
               {isLoading && (
                  <div
                     role="status"
                     className="flex items-center gap-2 rounded-xl border border-border-default bg-surface-nested p-3 text-sm text-text-secondary"
                  >
                     <Loader2 className="h-4 w-4 animate-spin" />
                     Loading presets...
                  </div>
               )}

               {!isLoading && errorMsg && (
                  <div
                     role="alert"
                     className="rounded-xl border border-feedback-error-text/40 bg-feedback-error-bg p-3 text-xs text-feedback-error-text"
                  >
                     {errorMsg}
                  </div>
               )}

               {!isLoading && !errorMsg && presets.length === 0 && (
                  <div className="rounded-xl border border-border-default bg-surface-nested p-3 text-sm text-text-secondary">
                     No unassigned participants to sort into teams.
                  </div>
               )}

               {!isLoading &&
                  !errorMsg &&
                  presets.map((preset, index) => (
                     <button
                        key={preset.id}
                        type="button"
                        data-testid={`auto-team-preset-option-${index}`}
                        onClick={() => setSelectedPresetIndex(index)}
                        aria-pressed={selectedPresetIndex === index}
                        className={`w-full rounded-xl border p-3 text-left transition-colors ${
                           selectedPresetIndex === index
                              ? "border-white bg-surface-primary shadow-md"
                              : "border-border-default bg-surface-nested hover:border-white/30"
                        }`}
                     >
                        <span className="block text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                           Preset {index + 1}
                        </span>
                        <span className="mt-1 block text-sm font-medium text-text-primary">
                           {describePreset(preset, candidates)}
                        </span>
                     </button>
                  ))}
            </div>

            <DialogFooter>
               <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleOpenChange(false)}
                  disabled={isPending}
               >
                  Cancel
               </Button>
               <Button
                  type="button"
                  onClick={handleApply}
                  disabled={isPending || selectedPresetIndex == null}
               >
                  {isPending ? "Applying..." : "Apply Preset"}
               </Button>
            </DialogFooter>
         </DialogContent>
      </Dialog>
   );
}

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
import { formatSecondsToClock } from "@/features/study-logs/domain/duration";

interface AutoTeamModalProps {
   challengeId: string;
   isOpen: boolean;
   onOpenChange: (open: boolean) => void;
}

interface TeamRosterColumn {
   teamId: string;
   teamName: string;
   participantIds: string[];
}

function groupPresetTeams(preset: AutoTeamPreset): TeamRosterColumn[] {
   const teams = new Map<string, TeamRosterColumn>();

   for (const assignment of preset.assignments) {
      let team = teams.get(assignment.teamId);
      if (!team) {
         team = {
            teamId: assignment.teamId,
            teamName: assignment.teamName,
            participantIds: [],
         };
         teams.set(team.teamId, team);
      }
      team.participantIds.push(...assignment.participantIds);
   }

   return Array.from(teams.values());
}

function formatBattleDateRange(startAt: string, endAt: string): string {
   const format = (value: string) =>
      new Date(value).toLocaleDateString("en-US", {
         month: "short",
         day: "numeric",
         year: "numeric",
         timeZone: "UTC",
      });
   return `${format(startAt)} – ${format(endAt)}`;
}

function averageTargetSeconds(
   team: TeamRosterColumn,
   candidates: AutoTeamCandidateInput[]
): number | null {
   const targets = team.participantIds
      .map((participantId) =>
         candidates.find(
            (candidate) => candidate.participantId === participantId
         )
      )
      .filter(
         (candidate): candidate is AutoTeamCandidateInput =>
            candidate !== undefined
      )
      .map((candidate) => candidate.targetSeconds);

   if (targets.length === 0) {
      return null;
   }

   return Math.round(
      targets.reduce((total, targetSeconds) => total + targetSeconds, 0) /
         targets.length
   );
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
         <DialogContent className="w-[calc(100%-2rem)] max-w-6xl p-4 sm:p-6">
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

            <div className="max-h-[min(62vh,36rem)] overflow-y-auto pr-1">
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

               {!isLoading && !errorMsg && presets.length > 0 && (
                  <div
                     data-testid="auto-team-preset-list"
                     className="flex gap-3 overflow-x-auto pb-2 xl:grid xl:grid-cols-3 xl:overflow-visible"
                  >
                     {presets.map((preset, index) => (
                        <div
                           key={preset.id}
                           data-testid={`auto-team-preset-card-${index}`}
                           className={`w-[min(82vw,24rem)] shrink-0 rounded-xl border p-3 transition-colors xl:w-full xl:min-w-0 xl:p-4 ${
                              selectedPresetIndex === index
                                 ? "border-white bg-surface-primary shadow-md"
                                 : "border-border-default bg-surface-nested"
                           }`}
                        >
                           <button
                              type="button"
                              data-testid={`auto-team-preset-option-${index}`}
                              onClick={() => setSelectedPresetIndex(index)}
                              aria-pressed={selectedPresetIndex === index}
                              className="w-full rounded-lg p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                           >
                              <span className="block text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                                 Preset {index + 1}
                              </span>
                              <span className="mt-1 block text-xs text-text-secondary">
                                 Select this roster arrangement
                              </span>
                           </button>

                           <div
                              data-testid={`auto-team-roster-columns-${index}`}
                              className="mt-3 grid grid-flow-col auto-cols-[minmax(10rem,1fr)] gap-2 overflow-x-auto pb-1"
                           >
                              {groupPresetTeams(preset).map((team) => {
                                 const average = averageTargetSeconds(
                                    team,
                                    candidates
                                 );

                                 return (
                                    <div
                                       key={team.teamId}
                                       data-testid={`auto-team-column-${index}-${team.teamId}`}
                                       className="min-w-0 rounded-lg border border-border-default bg-surface-primary p-2 xl:p-3"
                                    >
                                       <span
                                          className="block truncate text-xs font-semibold text-text-primary"
                                          title={team.teamName}
                                       >
                                          {team.teamName}
                                       </span>
                                       <span className="mt-1 block text-label leading-tight text-text-tertiary">
                                          Avg weekly target{" "}
                                          <span
                                             data-testid={`auto-team-average-${index}-${team.teamId}`}
                                             className="font-mono tabular-nums text-text-secondary"
                                          >
                                             {average === null
                                                ? "—"
                                                : formatSecondsToClock(average)}
                                          </span>
                                       </span>

                                       <div className="mt-2 space-y-1.5">
                                          {team.participantIds.map(
                                             (participantId) => {
                                                const candidate =
                                                   candidates.find(
                                                      (entry) =>
                                                         entry.participantId ===
                                                         participantId
                                                   );
                                                const recentBattles =
                                                   candidate?.recentBattles?.slice(
                                                      0,
                                                      3
                                                   ) ?? [];
                                                const dailyTargetSeconds =
                                                   candidate === undefined
                                                      ? null
                                                      : Math.round(
                                                           candidate.targetSeconds /
                                                              7
                                                        );

                                                return (
                                                   <div
                                                      key={participantId}
                                                      className="min-w-0 rounded-md bg-surface-nested px-2 py-1.5"
                                                   >
                                                      <div className="flex min-w-0 items-center justify-between gap-2">
                                                         <span
                                                            className="min-w-0 truncate text-meta text-text-primary"
                                                            title={
                                                               candidate?.name ??
                                                               participantId
                                                            }
                                                         >
                                                            {candidate?.name ??
                                                               participantId}
                                                         </span>
                                                         <span className="shrink-0 text-right text-label text-text-secondary">
                                                            <span className="block text-label text-text-tertiary">
                                                               Weekly target
                                                            </span>
                                                            <span className="font-mono text-meta tabular-nums">
                                                               {candidate
                                                                  ? formatSecondsToClock(
                                                                       candidate.targetSeconds
                                                                    )
                                                                  : "—"}
                                                            </span>
                                                         </span>
                                                      </div>
                                                      {candidate && (
                                                         <>
                                                            <p className="mt-1 text-label leading-relaxed text-text-tertiary">
                                                               Daily target{" "}
                                                               <span className="font-mono tabular-nums text-text-secondary">
                                                                  {formatSecondsToClock(
                                                                     dailyTargetSeconds ??
                                                                        0
                                                                  )}
                                                               </span>
                                                               {recentBattles.length >
                                                               0 ? (
                                                                  <>
                                                                     {" "}
                                                                     · History
                                                                     avg{" "}
                                                                     <span className="font-mono tabular-nums text-text-secondary">
                                                                        {formatSecondsToClock(
                                                                           candidate.historicalDailyAverageSeconds ??
                                                                              dailyTargetSeconds ??
                                                                              0
                                                                        )}
                                                                     </span>{" "}
                                                                     ·{" "}
                                                                     {
                                                                        recentBattles.length
                                                                     }{" "}
                                                                     {recentBattles.length ===
                                                                     1
                                                                        ? "battle"
                                                                        : "battles"}
                                                                  </>
                                                               ) : (
                                                                  <>
                                                                     {" "}
                                                                     · No recent
                                                                     history (0
                                                                     battles)
                                                                  </>
                                                               )}
                                                            </p>
                                                            {recentBattles.length >
                                                               0 && (
                                                               <details className="mt-1.5 border-t border-border-default pt-1.5">
                                                                  <summary className="cursor-pointer text-label font-medium text-text-secondary hover:text-text-primary">
                                                                     Battle
                                                                     history
                                                                  </summary>
                                                                  <ul className="mt-1.5 space-y-1.5">
                                                                     {recentBattles.map(
                                                                        (
                                                                           battle
                                                                        ) => (
                                                                           <li
                                                                              key={
                                                                                 battle.challengeId
                                                                              }
                                                                              className="rounded border border-border-default bg-surface-primary/50 p-1.5 text-label"
                                                                           >
                                                                              <p
                                                                                 className="truncate font-medium text-text-primary"
                                                                                 title={
                                                                                    battle.title
                                                                                 }
                                                                              >
                                                                                 {
                                                                                    battle.title
                                                                                 }
                                                                              </p>
                                                                              <p className="mt-0.5 text-text-tertiary">
                                                                                 {formatBattleDateRange(
                                                                                    battle.startAt,
                                                                                    battle.endAt
                                                                                 )}{" "}
                                                                                 ·{" "}
                                                                                 {
                                                                                    battle.challengeDays
                                                                                 }{" "}
                                                                                 {battle.challengeDays ===
                                                                                 1
                                                                                    ? "day"
                                                                                    : "days"}
                                                                              </p>
                                                                              <p className="mt-0.5 text-text-secondary">
                                                                                 Avg{" "}
                                                                                 <span className="font-mono tabular-nums">
                                                                                    {formatSecondsToClock(
                                                                                       battle.averageDailyStudySeconds
                                                                                    )}
                                                                                 </span>
                                                                                 /day
                                                                                 ·
                                                                                 Counted{" "}
                                                                                 <span className="font-mono tabular-nums">
                                                                                    {formatSecondsToClock(
                                                                                       battle.countedStudySeconds
                                                                                    )}
                                                                                 </span>
                                                                              </p>
                                                                           </li>
                                                                        )
                                                                     )}
                                                                  </ul>
                                                               </details>
                                                            )}
                                                         </>
                                                      )}
                                                   </div>
                                                );
                                             }
                                          )}
                                          {team.participantIds.length === 0 && (
                                             <span className="block rounded-md bg-surface-nested px-2 py-1.5 text-label text-text-tertiary">
                                                No unassigned members
                                             </span>
                                          )}
                                       </div>
                                    </div>
                                 );
                              })}
                           </div>
                        </div>
                     ))}
                  </div>
               )}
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

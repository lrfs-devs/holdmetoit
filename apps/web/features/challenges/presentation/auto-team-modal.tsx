"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Users2 } from "lucide-react";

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
         <DialogContent className="grid-rows-[auto_minmax(0,1fr)_auto] max-h-[min(90dvh,56rem)] w-[calc(100%-1.5rem)] max-w-6xl gap-3 overflow-hidden p-3 sm:gap-4 sm:p-5">
            <DialogHeader className="pr-10 sm:pr-12">
               <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border-default bg-surface-nested text-icon-secondary">
                     <Users2 aria-hidden="true" className="h-4 w-4" />
                  </span>
                  Auto Create Teams
               </DialogTitle>
               <DialogDescription>
                  Compare balanced roster proposals, then choose one to assign.
                  You can still adjust the teams in the roster editor.
               </DialogDescription>
            </DialogHeader>

            <div className="min-h-0 overflow-y-auto overscroll-contain pr-1">
               {isLoading && (
                  <div
                     role="status"
                     aria-label="Loading auto team presets"
                     className="rounded-xl border border-border-default bg-surface-nested p-3 sm:p-4"
                  >
                     <div className="flex items-center gap-2 text-sm text-text-secondary">
                        <Loader2
                           aria-hidden="true"
                           className="h-4 w-4 animate-spin"
                        />
                        Loading balanced roster proposals…
                     </div>
                     <div aria-hidden="true" className="mt-4 space-y-3">
                        {[0, 1].map((skeleton) => (
                           <div
                              key={skeleton}
                              className="rounded-xl border border-border-default bg-surface-primary p-3"
                           >
                              <div className="h-4 w-28 animate-pulse rounded bg-surface-nested" />
                              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                                 {[0, 1].map((team) => (
                                    <div
                                       key={team}
                                       className="space-y-2 rounded-lg border border-border-default bg-surface-nested p-3"
                                    >
                                       <div className="h-3 w-24 animate-pulse rounded bg-surface-primary" />
                                       <div className="h-9 animate-pulse rounded-md bg-surface-primary" />
                                       <div className="h-9 animate-pulse rounded-md bg-surface-primary" />
                                    </div>
                                 ))}
                              </div>
                           </div>
                        ))}
                     </div>
                  </div>
               )}

               {!isLoading && errorMsg && (
                  <div
                     role="alert"
                     className="rounded-xl border border-feedback-error-text/40 bg-feedback-error-bg p-3 text-sm text-feedback-error-text"
                  >
                     {errorMsg}
                  </div>
               )}

               {!isLoading && !errorMsg && presets.length === 0 && (
                  <div className="rounded-xl border border-border-default bg-surface-nested p-4 text-sm text-text-secondary">
                     <p className="font-semibold text-text-primary">
                        No unassigned participants to organize
                     </p>
                     <p className="mt-1 text-text-tertiary">
                        Assign eligible participants to this challenge first,
                        then reopen auto team creation.
                     </p>
                  </div>
               )}

               {!isLoading && !errorMsg && presets.length > 0 && (
                  <div
                     data-testid="auto-team-preset-list"
                     className="space-y-3 sm:space-y-4"
                  >
                     {presets.map((preset, index) => {
                        const teams = groupPresetTeams(preset);
                        const participantCount = teams.reduce(
                           (total, team) => total + team.participantIds.length,
                           0
                        );
                        const isSelected = selectedPresetIndex === index;

                        return (
                           <section
                              key={preset.id}
                              data-testid={`auto-team-preset-card-${index}`}
                              aria-label={`Roster proposal ${index + 1}`}
                              className={`min-w-0 rounded-2xl border p-3 transition-colors sm:p-4 ${
                                 isSelected
                                    ? "border-border-brand bg-surface-primary shadow-sm ring-1 ring-border-brand"
                                    : "border-border-default bg-surface-nested"
                              }`}
                           >
                              <button
                                 type="button"
                                 data-testid={`auto-team-preset-option-${index}`}
                                 onClick={() => setSelectedPresetIndex(index)}
                                 aria-pressed={isSelected}
                                 className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl p-2 text-left transition-colors hover:bg-surface-primary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
                              >
                                 <span className="min-w-0">
                                    <span className="block text-label font-semibold uppercase tracking-wider text-text-tertiary">
                                       Proposal {index + 1}
                                    </span>
                                    <span className="mt-0.5 block text-sm text-text-primary">
                                       {participantCount}{" "}
                                       {participantCount === 1
                                          ? "member"
                                          : "members"}{" "}
                                       across {teams.length}{" "}
                                       {teams.length === 1 ? "team" : "teams"}
                                    </span>
                                 </span>
                                 <span
                                    className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-label font-semibold ${
                                       isSelected
                                          ? "border-border-brand bg-surface-brand-1 text-text-inverse"
                                          : "border-border-default bg-surface-primary text-text-secondary"
                                    }`}
                                 >
                                    {isSelected && (
                                       <Check
                                          aria-hidden="true"
                                          className="h-3.5 w-3.5"
                                       />
                                    )}
                                    {isSelected ? "Selected" : "Select"}
                                 </span>
                              </button>

                              <div
                                 data-testid={`auto-team-roster-columns-${index}`}
                                 className="mt-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3"
                              >
                                 {teams.map((team) => {
                                    const average = averageTargetSeconds(
                                       team,
                                       candidates
                                    );

                                    return (
                                       <div
                                          key={team.teamId}
                                          data-testid={`auto-team-column-${index}-${team.teamId}`}
                                          className="min-w-0 rounded-xl border border-border-default bg-surface-primary p-2.5 sm:p-3"
                                       >
                                          <div className="flex min-w-0 items-start justify-between gap-2 border-b border-border-default pb-2">
                                             <span
                                                className="min-w-0 truncate text-sm font-semibold text-text-primary"
                                                title={team.teamName}
                                             >
                                                {team.teamName}
                                             </span>
                                             <span className="shrink-0 text-right">
                                                <span className="block text-caption leading-tight text-text-tertiary">
                                                   Avg weekly target
                                                </span>
                                                <span
                                                   data-testid={`auto-team-average-${index}-${team.teamId}`}
                                                   className="font-mono text-meta tabular-nums text-text-secondary"
                                                >
                                                   {average === null
                                                      ? "—"
                                                      : formatSecondsToClock(
                                                           average
                                                        )}
                                                </span>
                                             </span>
                                          </div>

                                          <div className="mt-2 space-y-2">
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
                                                      <article
                                                         key={participantId}
                                                         className="min-w-0 rounded-lg border border-border-subtle bg-surface-nested p-2.5"
                                                      >
                                                         <div className="flex min-w-0 items-center justify-between gap-2">
                                                            <span
                                                               className="min-w-0 truncate text-meta font-medium text-text-primary"
                                                               title={
                                                                  candidate?.name ??
                                                                  participantId
                                                               }
                                                            >
                                                               {candidate?.name ??
                                                                  participantId}
                                                            </span>
                                                            <span className="shrink-0 rounded-lg border border-border-default bg-surface-primary px-2 py-1 text-right">
                                                               <span className="block text-caption leading-tight text-text-tertiary">
                                                                  Weekly target
                                                               </span>
                                                               <span className="font-mono text-meta tabular-nums text-text-secondary">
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
                                                               <dl className="mt-2 grid grid-cols-1 gap-1 border-t border-border-default pt-2 text-label sm:grid-cols-2">
                                                                  <div className="flex min-w-0 items-center justify-between gap-2">
                                                                     <dt className="text-text-tertiary">
                                                                        Daily
                                                                        target
                                                                     </dt>
                                                                     <dd className="shrink-0 font-mono tabular-nums text-text-secondary">
                                                                        {formatSecondsToClock(
                                                                           dailyTargetSeconds ??
                                                                              0
                                                                        )}
                                                                     </dd>
                                                                  </div>
                                                                  {recentBattles.length >
                                                                     0 && (
                                                                     <div className="flex min-w-0 items-center justify-between gap-2">
                                                                        <dt className="text-text-tertiary">
                                                                           History
                                                                           avg
                                                                        </dt>
                                                                        <dd className="shrink-0 font-mono tabular-nums text-text-secondary">
                                                                           {formatSecondsToClock(
                                                                              candidate.historicalDailyAverageSeconds ??
                                                                                 dailyTargetSeconds ??
                                                                                 0
                                                                           )}
                                                                        </dd>
                                                                     </div>
                                                                  )}
                                                               </dl>

                                                               {recentBattles.length >
                                                               0 ? (
                                                                  <>
                                                                     <p className="mt-1 text-label text-text-tertiary">
                                                                        {
                                                                           recentBattles.length
                                                                        }{" "}
                                                                        {recentBattles.length ===
                                                                        1
                                                                           ? "recent battle"
                                                                           : "recent battles"}
                                                                     </p>
                                                                     <details className="mt-1 border-t border-border-default pt-1">
                                                                        <summary className="flex min-h-11 cursor-pointer items-center rounded-md px-1 text-label font-medium text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus">
                                                                           View
                                                                           battle
                                                                           history
                                                                        </summary>
                                                                        <ul className="space-y-2 pb-1">
                                                                           {recentBattles.map(
                                                                              (
                                                                                 battle
                                                                              ) => (
                                                                                 <li
                                                                                    key={
                                                                                       battle.challengeId
                                                                                    }
                                                                                    className="rounded-lg border border-border-default bg-surface-primary p-2 text-label"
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
                                                                                    <p className="mt-1 text-text-tertiary">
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
                                                                                    <p className="mt-1 text-text-secondary">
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
                                                                  </>
                                                               ) : (
                                                                  <p className="mt-2 border-t border-border-default pt-2 text-label text-text-tertiary">
                                                                     No recent
                                                                     history (0
                                                                     battles)
                                                                  </p>
                                                               )}
                                                            </>
                                                         )}
                                                      </article>
                                                   );
                                                }
                                             )}
                                             {team.participantIds.length ===
                                                0 && (
                                                <p className="rounded-lg border border-dashed border-border-default bg-surface-nested px-3 py-4 text-center text-label text-text-tertiary">
                                                   No unassigned members
                                                </p>
                                             )}
                                          </div>
                                       </div>
                                    );
                                 })}
                              </div>
                           </section>
                        );
                     })}
                  </div>
               )}
            </div>

            <DialogFooter className="gap-2 sm:flex-row">
               <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleOpenChange(false)}
                  disabled={isPending}
                  className="min-h-11 w-full sm:w-auto"
               >
                  Cancel
               </Button>
               <Button
                  type="button"
                  onClick={handleApply}
                  disabled={isPending || selectedPresetIndex == null}
                  className="min-h-11 w-full sm:w-auto"
               >
                  {isPending ? "Applying..." : "Apply Preset"}
               </Button>
            </DialogFooter>
         </DialogContent>
      </Dialog>
   );
}

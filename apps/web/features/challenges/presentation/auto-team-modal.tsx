"use client";

import {
   useCallback,
   useEffect,
   useMemo,
   useState,
   useTransition,
} from "react";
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
   acceptTeamFormationAnnouncementAction,
   applyAutoTeamPresetAction,
   getAutoTeamPresetsAction,
} from "@/features/challenges/api/auto-team.actions";
import { TEAM_FORMATION_ACCEPTANCE_COOLDOWN_SECONDS } from "@/features/announcements/domain/announcement.types";
import {
   buildAutoTeamMatrix,
   getAutoTeamPresetFingerprint,
   type AutoTeamCandidateInput,
   type AutoTeamEligibleFormat,
   type AutoTeamMatrix,
   type AutoTeamPreset,
} from "@/features/challenges/domain/auto-team-creation";
import { getTeamColorPalette } from "@/features/challenges/domain/team-colors";
import { formatSecondsToClock } from "@/features/study-logs/domain/duration";

interface AutoTeamModalProps {
   challengeId: string;
   isOpen: boolean;
   onOpenChange: (open: boolean) => void;
}

interface PendingAnnouncementState {
   id: string;
   acceptReadyAt: string;
   remainingMs: number;
}

function formatCooldown(seconds: number): string {
   const safe = Math.max(0, Math.ceil(seconds));
   const minutes = Math.floor(safe / 60);
   const secs = safe % 60;
   return `${minutes}:${String(secs).padStart(2, "0")}`;
}

function matrixColumnTemplateCount(presets: AutoTeamMatrix["presets"]) {
   return `minmax(140px,1fr) 104px 96px 104px repeat(${presets.length}, 156px)`;
}

/** Admin dialog that shows the member x preset matrix and applies a selection. */
export function AutoTeamModal({
   challengeId,
   isOpen,
   onOpenChange,
}: AutoTeamModalProps) {
   const router = useRouter();
   const [presets, setPresets] = useState<AutoTeamPreset[]>([]);
   const [candidates, setCandidates] = useState<AutoTeamCandidateInput[]>([]);
   const [format, setFormat] = useState<AutoTeamEligibleFormat | null>(null);
   const [teamColors, setTeamColors] = useState<
      Array<{ teamId: string; color: string | null }>
   >([]);
   const [isLoading, setIsLoading] = useState(false);
   const [errorMsg, setErrorMsg] = useState<string | null>(null);
   const [selectedPresetIndex, setSelectedPresetIndex] = useState<
      number | null
   >(null);
   const [pendingAnnouncement, setPendingAnnouncement] =
      useState<PendingAnnouncementState | null>(null);
   const [acceptDeadlineMs, setAcceptDeadlineMs] = useState<number | null>(
      null
   );
   const [remainingSeconds, setRemainingSeconds] = useState(0);
   const [isPending, startTransition] = useTransition();
   const [isAccepting, startAcceptTransition] = useTransition();

   const beginCooldown = useCallback((pending: PendingAnnouncementState) => {
      const remainingMs = Math.max(0, pending.remainingMs);
      setPendingAnnouncement(pending);
      setAcceptDeadlineMs(Date.now() + remainingMs);
      setRemainingSeconds(Math.ceil(remainingMs / 1000));
      setErrorMsg(null);
   }, []);

   useEffect(() => {
      if (!isOpen) {
         return;
      }
      let cancelled = false;
      setIsLoading(true);
      setErrorMsg(null);
      setSelectedPresetIndex(null);
      setFormat(null);
      setPresets([]);
      setCandidates([]);
      setTeamColors([]);
      setPendingAnnouncement(null);
      setAcceptDeadlineMs(null);
      setRemainingSeconds(0);

      getAutoTeamPresetsAction({ challengeId })
         .then((result) => {
            if (cancelled) return;
            if (!result.ok || !result.data) {
               setErrorMsg(
                  result.ok ? "No presets available." : result.message
               );
               setPresets([]);
               setCandidates([]);
               setTeamColors([]);
               setFormat(null);
               setSelectedPresetIndex(null);
               setIsLoading(false);
               return;
            }
            setPresets(result.data.presets);
            setCandidates(result.data.candidates);
            setTeamColors(result.data.teamColors);
            setFormat(result.data.format);
            setSelectedPresetIndex(result.data.presets.length > 0 ? 0 : null);
            if (result.data.pendingTeamFormationAnnouncement) {
               beginCooldown(result.data.pendingTeamFormationAnnouncement);
            }
            setIsLoading(false);
         })
         .catch(() => {
            if (cancelled) return;
            setErrorMsg("Could not load auto team presets.");
            setPresets([]);
            setCandidates([]);
            setTeamColors([]);
            setFormat(null);
            setSelectedPresetIndex(null);
            setIsLoading(false);
         });

      return () => {
         cancelled = true;
      };
   }, [isOpen, challengeId, beginCooldown]);

   useEffect(() => {
      if (!pendingAnnouncement || acceptDeadlineMs == null) return;
      const tick = () => {
         const remainingMs = Math.max(0, acceptDeadlineMs - Date.now());
         setRemainingSeconds(Math.ceil(remainingMs / 1000));
      };
      tick();
      if (Date.now() >= acceptDeadlineMs) return;
      const timer = window.setInterval(tick, 250);
      return () => window.clearInterval(timer);
   }, [pendingAnnouncement, acceptDeadlineMs]);

   const matrix: AutoTeamMatrix | null = useMemo(
      () =>
         presets.length > 0
            ? buildAutoTeamMatrix({ presets, candidates })
            : null,
      [presets, candidates]
   );

   const teamColorById = useMemo(
      () =>
         new Map(
            teamColors.map(({ teamId, color }) => [teamId, color] as const)
         ),
      [teamColors]
   );
   const isDuoMode = format === "DUOS" || matrix?.presets[0]?.kind === "duo";
   const selectedPreset =
      selectedPresetIndex == null
         ? undefined
         : matrix?.presets[selectedPresetIndex];
   const selectedAssignmentPreset =
      selectedPresetIndex == null ? undefined : presets[selectedPresetIndex];

   const handleOpenChange = (open: boolean) => {
      if (isPending || isAccepting) return;
      onOpenChange(open);
   };

   const handleApply = () => {
      if (
         isLoading ||
         errorMsg ||
         selectedPresetIndex == null ||
         !selectedAssignmentPreset ||
         !format ||
         isPending ||
         isAccepting
      ) {
         return;
      }
      startTransition(async () => {
         const result = await applyAutoTeamPresetAction({
            challengeId,
            presetIndex: selectedPresetIndex,
            format,
            presetFingerprint: getAutoTeamPresetFingerprint(
               selectedAssignmentPreset
            ),
         });

         if (!result.ok) {
            setErrorMsg(result.message);
            return;
         }

         const pending = result.data?.teamFormationAnnouncement ?? null;
         router.refresh();
         if (pending) {
            beginCooldown(pending);
            return;
         }

         onOpenChange(false);
      });
   };

   const handleAccept = () => {
      if (
         !pendingAnnouncement ||
         remainingSeconds > 0 ||
         isAccepting ||
         isPending
      ) {
         return;
      }
      startAcceptTransition(async () => {
         const result = await acceptTeamFormationAnnouncementAction({
            challengeId,
         });
         if (!result.ok) {
            setErrorMsg(result.message);
            if (
               result.code === "NOT_FOUND" ||
               result.code === "ROSTER_INCOMPLETE"
            ) {
               setPendingAnnouncement(null);
               setAcceptDeadlineMs(null);
            }
            return;
         }

         onOpenChange(false);
         router.refresh();
      });
   };

   const commonHeaderCells = [
      "Member",
      "Weekly target",
      "Daily target",
      "Recent battles",
   ];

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
                  {pendingAnnouncement
                     ? "Review the formed teams and accept the announcement once the cooldown ends."
                     : "Pick a preset roster. You can still adjust assignments afterwards using the roster editor."}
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

               {!isLoading && pendingAnnouncement && (
                  <div
                     data-testid="auto-team-acceptance-step"
                     className="rounded-xl border border-border-default bg-surface-nested p-4 sm:p-5"
                  >
                     <p className="text-base font-semibold text-text-primary">
                        Teams formed
                     </p>
                     <p className="mt-1 text-sm text-text-secondary">
                        Team formation announcement unlocks after a{" "}
                        {TEAM_FORMATION_ACCEPTANCE_COOLDOWN_SECONDS}-second
                        cooldown.
                     </p>
                     <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-border-default bg-surface-primary px-3 py-2.5">
                        <span className="text-sm font-medium text-text-secondary">
                           Cooldown
                        </span>
                        <span
                           data-testid="auto-team-cooldown"
                           className="font-mono text-lg font-semibold tabular-nums text-text-primary"
                           suppressHydrationWarning
                        >
                           {formatCooldown(remainingSeconds)}
                        </span>
                     </div>
                     <p className="mt-3 text-xs text-text-tertiary">
                        {remainingSeconds > 0
                           ? "Accept unlocks when the countdown reaches 0:00."
                           : "Cooldown complete. Click Accept to release the announcement."}
                     </p>
                  </div>
               )}

               {!isLoading &&
                  !errorMsg &&
                  !pendingAnnouncement &&
                  presets.length === 0 && (
                     <div className="rounded-xl border border-border-default bg-surface-nested p-4 text-sm text-text-secondary">
                        {candidates.length === 0 ? (
                           <>
                              <p className="font-semibold text-text-primary">
                                 No unassigned participants to organize
                              </p>
                              <p className="mt-1 text-text-tertiary">
                                 Assign eligible participants to this challenge
                                 first, then reopen auto team creation.
                              </p>
                           </>
                        ) : format === "DUOS" && candidates.length === 1 ? (
                           <>
                              <p className="font-semibold text-text-primary">
                                 Another participant must enroll
                              </p>
                              <p className="mt-1 text-text-tertiary">
                                 Duo auto-creation needs at least two eligible
                                 participants. Reopen it after another
                                 participant enrolls.
                              </p>
                           </>
                        ) : (
                           <>
                              <p className="font-semibold text-text-primary">
                                 No auto-team presets available
                              </p>
                              <p className="mt-1 text-text-tertiary">
                                 Eligible participants could not be grouped with
                                 the current team configuration.
                              </p>
                           </>
                        )}
                     </div>
                  )}

               {!isLoading &&
                  !errorMsg &&
                  !pendingAnnouncement &&
                  matrix &&
                  isDuoMode && (
                     <div
                        data-testid="auto-team-duo-proposals"
                        className="space-y-3"
                     >
                        <div
                           role="group"
                           aria-label="Duo pairing presets"
                           className="grid grid-cols-3 gap-2"
                        >
                           {matrix.presets.map((preset, index) => {
                              const isSelected = selectedPresetIndex === index;
                              return (
                                 <button
                                    key={preset.id}
                                    type="button"
                                    data-testid={`auto-team-duo-preset-${index}`}
                                    onClick={() =>
                                       setSelectedPresetIndex(index)
                                    }
                                    aria-pressed={isSelected}
                                    aria-label={`Select Duo preset ${index + 1}`}
                                    className={`flex min-h-11 min-w-0 flex-col items-start justify-center gap-0.5 rounded-lg border px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus sm:flex-row sm:items-center sm:justify-between sm:gap-1 sm:px-3 sm:py-2 ${
                                       isSelected
                                          ? "border-border-focus bg-surface-primary text-text-primary"
                                          : "border-border-default bg-surface-nested text-text-secondary"
                                    }`}
                                 >
                                    <span className="truncate text-xs font-semibold sm:text-sm">
                                       Preset {index + 1}
                                    </span>
                                    <span className="shrink-0 text-label text-text-tertiary">
                                       {preset.gapLabel}
                                    </span>
                                 </button>
                              );
                           })}
                        </div>

                        <div
                           data-testid="auto-team-duo-pairs"
                           className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3"
                        >
                           {selectedPreset?.duos.map((duo, index) => (
                              <article
                                 key={`${duo.teamId}-${index}`}
                                 data-testid={`auto-team-duo-pair-${index}`}
                                 className="min-w-0 rounded-xl border border-border-default bg-surface-primary p-3"
                              >
                                 <div className="flex min-w-0 items-center justify-between gap-2">
                                    <div className="flex min-w-0 items-center gap-2">
                                       <span
                                          data-testid={`auto-team-duo-team-dot-${selectedPresetIndex ?? 0}-${duo.teamId}`}
                                          aria-hidden="true"
                                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                                          style={{
                                             backgroundColor:
                                                getTeamColorPalette(
                                                   teamColorById.get(
                                                      duo.teamId
                                                   ),
                                                   index
                                                ).solid,
                                          }}
                                       />
                                       <span className="truncate text-sm font-semibold text-text-primary">
                                          {duo.teamName}
                                       </span>
                                    </div>
                                    <span className="shrink-0 text-right text-label text-text-secondary">
                                       <span className="block text-text-tertiary">
                                          Pair average
                                       </span>
                                       <span className="font-mono tabular-nums text-text-primary">
                                          {duo.averageLabel}
                                       </span>
                                    </span>
                                 </div>
                                 <div className="mt-3 space-y-2">
                                    {duo.members.map((member) => (
                                       <div
                                          key={member.participantId}
                                          className="flex min-w-0 items-center justify-between gap-2 rounded-lg bg-surface-nested px-2 py-2"
                                       >
                                          <span className="min-w-0 truncate text-sm text-text-primary">
                                             {member.name}
                                          </span>
                                          <span className="shrink-0 text-right font-mono text-label tabular-nums text-text-secondary">
                                             <span className="block">
                                                Wk{" "}
                                                {formatSecondsToClock(
                                                   member.weeklyTargetSeconds
                                                )}
                                             </span>
                                             <span className="block text-text-tertiary">
                                                Day{" "}
                                                {formatSecondsToClock(
                                                   member.dailyTargetSeconds
                                                )}
                                             </span>
                                          </span>
                                       </div>
                                    ))}
                                 </div>
                              </article>
                           ))}
                        </div>

                        {selectedPreset && (
                           <p
                              data-testid="auto-team-matrix-summary"
                              className="text-xs text-text-tertiary"
                           >
                              {selectedPreset.summary}
                           </p>
                        )}
                     </div>
                  )}

               {!isLoading &&
                  !errorMsg &&
                  !pendingAnnouncement &&
                  matrix &&
                  !isDuoMode && (
                     <div className="space-y-3 sm:space-4">
                        <div
                           data-testid="auto-team-matrix"
                           className="overflow-x-auto rounded-xl border border-border-default bg-surface-primary"
                        >
                           <div
                              className="grid min-w-0"
                              style={{
                                 gridTemplateColumns: matrixColumnTemplateCount(
                                    matrix.presets
                                 ),
                              }}
                           >
                              {commonHeaderCells.map((label) => (
                                 <span
                                    key={label}
                                    className="flex items-end border-b border-border-default px-3 py-2 text-label text-text-tertiary"
                                 >
                                    {label}
                                 </span>
                              ))}
                              {matrix.presets.map((preset, index) => {
                                 const isSelected =
                                    selectedPresetIndex === index;
                                 return (
                                    <button
                                       key={preset.id}
                                       type="button"
                                       data-testid={`auto-team-matrix-preset-${index}`}
                                       onClick={() =>
                                          setSelectedPresetIndex(index)
                                       }
                                       aria-pressed={isSelected}
                                       className={`flex min-w-0 flex-col items-start gap-1 border-t border-border-default px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus ${
                                          isSelected
                                             ? "bg-surface-primary"
                                             : "bg-surface-nested"
                                       }`}
                                    >
                                       <span className="flex items-center gap-2 text-sm font-semibold">
                                          <span className="flex h-4 w-4 items-center justify-center rounded-full border-2 border-border-default">
                                             {isSelected && (
                                                <span className="h-2 w-2 rounded-full bg-current" />
                                             )}
                                          </span>
                                          Preset {index + 1}
                                       </span>
                                       <span
                                          data-testid={`auto-team-matrix-gap-${index}`}
                                          className="rounded-full bg-surface-nested px-2 py-0.5 text-label font-medium"
                                       >
                                          {preset.gapLabel}
                                       </span>
                                       {preset.teams.map((team, teamIndex) => (
                                          <span
                                             key={team.teamId}
                                             className="flex items-center gap-2 text-label text-text-secondary"
                                          >
                                             <span
                                                data-testid={`auto-team-matrix-team-dot-${index}-${team.teamId}`}
                                                aria-hidden="true"
                                                className="h-2 w-2 shrink-0 rounded-full"
                                                style={{
                                                   backgroundColor:
                                                      getTeamColorPalette(
                                                         teamColorById.get(
                                                            team.teamId
                                                         ),
                                                         teamIndex
                                                      ).solid,
                                                }}
                                             />
                                             {team.teamName}
                                             <span className="font-mono tabular-nums">
                                                {team.averageLabel}
                                             </span>
                                          </span>
                                       ))}
                                    </button>
                                 );
                              })}
                           </div>

                           {matrix.members.map((member) => (
                              <div
                                 key={member.participantId}
                                 data-testid={`auto-team-matrix-member-${member.participantId}`}
                                 className="grid min-w-0 border-b border-border-default"
                                 style={{
                                    gridTemplateColumns:
                                       matrixColumnTemplateCount(
                                          matrix.presets
                                       ),
                                 }}
                              >
                                 <span className="flex items-center px-3 text-sm">
                                    {member.name}
                                 </span>
                                 <span className="flex items-center justify-end px-3 py-2 font-mono text-xs tabular-nums text-text-secondary">
                                    {formatSecondsToClock(
                                       member.weeklyTargetSeconds
                                    )}
                                 </span>
                                 <span className="flex items-center justify-end px-3 py-2 font-mono text-xs tabular-nums text-text-secondary">
                                    {formatSecondsToClock(
                                       member.dailyTargetSeconds
                                    )}
                                 </span>
                                 <span className="flex items-center justify-end px-3 py-2 text-xs text-text-tertiary">
                                    {member.recentBattles}
                                 </span>
                                 {matrix.presets.map((preset, index) => {
                                    const isSelected =
                                       selectedPresetIndex === index;
                                    const teamId =
                                       preset.memberTeamIdByParticipant.get(
                                          member.participantId
                                       ) ?? null;
                                    const team = teamId
                                       ? preset.teams.find(
                                            (entry) => entry.teamId === teamId
                                         )
                                       : undefined;
                                    return (
                                       <span
                                          key={index}
                                          className={`flex items-center justify-center px-1 py-2 text-xs ${
                                             isSelected
                                                ? "bg-surface-primary"
                                                : "bg-surface-nested"
                                          }`}
                                       >
                                          {team ? team.teamName : "—"}
                                       </span>
                                    );
                                 })}
                              </div>
                           ))}
                        </div>
                        {selectedPreset && (
                           <p
                              data-testid="auto-team-matrix-summary"
                              className="text-xs text-text-tertiary"
                           >
                              {selectedPreset.summary}
                           </p>
                        )}
                     </div>
                  )}
            </div>

            <DialogFooter className="gap-2 sm:flex-row">
               {pendingAnnouncement ? (
                  <>
                     <Button
                        type="button"
                        variant="outline"
                        onClick={() => handleOpenChange(false)}
                        disabled={isAccepting || isPending}
                        className="min-h-11 w-full sm:w-auto"
                     >
                        Close
                     </Button>
                     <Button
                        type="button"
                        data-testid="auto-team-accept-button"
                        onClick={handleAccept}
                        disabled={
                           remainingSeconds > 0 || isAccepting || isPending
                        }
                        className="min-h-11 w-full sm:w-auto"
                     >
                        {isAccepting
                           ? "Accepting..."
                           : remainingSeconds > 0
                             ? `Accept (${formatCooldown(remainingSeconds)})`
                             : "Accept"}
                     </Button>
                  </>
               ) : (
                  <>
                     <Button
                        type="button"
                        variant="outline"
                        onClick={() => handleOpenChange(false)}
                        disabled={isPending || isAccepting}
                        className="min-h-11 w-full sm:w-auto"
                     >
                        Cancel
                     </Button>
                     <Button
                        type="button"
                        onClick={handleApply}
                        disabled={
                           isPending ||
                           isAccepting ||
                           isLoading ||
                           Boolean(errorMsg) ||
                           selectedPresetIndex == null ||
                           !selectedAssignmentPreset ||
                           !format
                        }
                        className="min-h-11 w-full sm:w-auto"
                     >
                        {isPending
                           ? "Applying..."
                           : `Apply Preset ${(selectedPresetIndex ?? 0) + 1}`}
                     </Button>
                  </>
               )}
            </DialogFooter>
         </DialogContent>
      </Dialog>
   );
}

# Auto Team Creation (Issue #160 / KAN-22)

## 1. Executive Summary & Scope

Admins can sort unassigned participants into teams from the challenge header
(the challenge hero banner). A "Auto Create Teams" button is rendered only for
admins and only for challenges whose format is `TEAM_VS_TEAM` or `DUOS`
(`SOLOS` hides the feature). The button is hidden once the challenge is
`COMPLETED` or its results are locked.

Behavior by format:

- `TEAM_VS_TEAM`: presets are generated over the wizard-created team rosters
  (2-3 teams). Up to 3 unique arrangements are offered using the current
  caliber score; the admin picks one, then can adjust manually via the roster
  editor.
- `DUOS`: up to three distinct pairings are generated from deterministic
  rotations between the higher- and lower-caliber halves, then ranked by the
  spread and variance of pair caliber averages. An odd median participant stays
  unassigned. Admins can compare the options and choose one.
- `SOLOS`: no button, no presets.
- After applying a preset, the action reports whether team formation is now complete.
  When every non-withdrawn participant has a `teamId`, a pending `TEAM_FORMATION_DONE`
  outbox row is created with `acceptReadyAt = now + 60s` (not sent immediately). The modal
  closes normally and a top-right Sonner toast slides in with a live 60-second countdown and
  **Accept** / **Decline** actions. **Accept** is available immediately while the countdown is
  running; `acceptTeamFormationAnnouncementAction` re-validates the complete roster and clears
  `acceptReadyAt` so Tasker delivers on its next poll. **Decline** marks the pending row
  `SKIPPED` with a `Declined by admin` marker instead of deleting it, so the dedupe key keeps
  the ypt-bot scheduler from re-enqueueing it after the countdown.
  If neither action is taken, Tasker automatically claims the row once `acceptReadyAt` is due.
  Resetting teams while the countdown is running deletes the pending row (or declined
  tombstone) and dismisses the toast (automatic decline), allowing a later re-formation to
  enqueue a fresh announcement. Reopening **Auto Create Teams** always shows the normal preset
  flow, re-emitting the toast if a pending announcement still exists. Incomplete rosters
  (e.g., odd DUOS leftover) create no pending row and keep the scheduler fallback for later
  manual completion.

A participant's caliber score is the nearest integer second of
`0.6 × declared daily target + 0.4 × historical daily average`, where the
current declared daily target is `targetSeconds / 7`. Historical pace combines
counted study seconds across the participant's latest three eligible finalized
battles, divided by the total challenge days in those battles. With no history,
the declared daily target is used as a neutral historical baseline.

Only unassigned participants (`teamId == null`, not withdrawn) are considered;
already-assigned participants are never touched.

## 2. Domain State Machine & Decisions

Pure logic lives in `apps/web/features/challenges/domain/auto-team-creation.ts` (Law L7: no framework imports).

Key functions:

- `isAutoTeamFormatSupported(format)` — only `TEAM_VS_TEAM` | `DUOS`.
- `canAutoCreateTeams({ status, resultsLockedAt })` — true while the challenge is not `COMPLETED` and results are not locked.
- `summarizeAutoTeamHistory({ targetSeconds, battles })` — sorts by result-lock time, keeps the latest 3, applies the per-battle daily and target caps, counts missing log days as zero, and returns recent battle summaries, historical daily average, and caliber score.
- `selectAutoTeamCandidates(rows)` — filters to unassigned, non-withdrawn participants and attaches the pure history summary.
- `buildAutoTeamPlan({ format, candidates, teams })` — returns `AutoTeamPreset[]`, ordering and balancing by caliber score.
- `buildAutoTeamMatrix({ presets, candidates })` — builds the comparison model for the modal. Team battles use a member x preset matrix with team averages and balance summaries; Duo presets include pair members, weekly/daily targets, pair averages, pair counts, and a pair-average range summary.
   - `TEAM_VS_TEAM`: presets from up to 3 deduplicated strategies (`greedyLeastLoaded`, `snakeDraft`, `reverseFill`); a strategy is skipped when it would exceed a team's `maxMembers`.
   - `DUOS`: up to 3 unique deterministic rotations pair the upper and lower caliber halves. Candidates are ranked by pair-average range, then variance, and each pair is placed on a team with capacity for two more. An odd leftover (the median) stays unassigned.

The repository fetches eligible history for all candidate users in one query. It excludes the current challenge, withdrawn participants, deleted challenges, and challenges without `resultsLockedAt`. It uses each challenge's locked daily/target cap snapshots; only legacy null snapshots fall back to `getEffectiveYptSettings()`. User IDs are used only for this server-side grouping and are not included in the client candidate model.

Errors: `AutoTeamCreationError` with codes `SOLOS_NOT_SUPPORTED`, `TEAM_COUNT_INVALID`.

## 3. Database Persistence Models

No schema or migration change. History reads the existing `ChallengeParticipant`, `DailyStudyLog`, and `Challenge` records plus `lockedMaxCountedDailyStudySeconds` and `lockedCapChallengeHoursAtTarget` snapshots.

- `ChallengeParticipant.teamId` is updated to the preset's team for each assigned participant.
- Applying a preset records one `ROSTER_AUTO_ASSIGNED` event per assigned participant, with target type `PARTICIPANT`, previousValue `{ teamId: null }`, and the selected `teamId` in `newValue`.
- Bulk reset records one challenge-scoped `ROSTER_RESET` event with counts and prior participants grouped by team in `previousValue`; `newValue` describes the unassigned roster. Individual roster reassignment continues to use one `ROSTER_EDIT` event per participant.

## 4. Developer & Operator Usage Guide

Server actions (admin-gated via `requireAdminUser`):

```ts
// Load presets for the modal
const result = await getAutoTeamPresetsAction({ challengeId });
if (result.ok && result.data) {
   // result.data.presets: AutoTeamPreset[]
   // result.data.candidates: AutoTeamCandidateInput[] (for display names)
   // result.data.teamColors: { teamId: string; color: string | null }[]
}

// Apply a selected preset
const applied = await applyAutoTeamPresetAction({
   challengeId,
   presetIndex: 0,
});
// applied.data?.teamFormationAnnouncement => { id, acceptReadyAt, remainingMs } | null

// Accept immediately (even during the countdown) or after it
const accepted = await acceptTeamFormationAnnouncementAction({ challengeId });

// Cancel the pending announcement (teams stay as assigned)
const declined = await declineTeamFormationAnnouncementAction({ challengeId });
```

Domain usage:

```ts
import {
   buildAutoTeamPlan,
   canAutoCreateTeams,
   isAutoTeamFormatSupported,
   selectAutoTeamCandidates,
} from "@/features/challenges/domain/auto-team-creation";

const plan = buildAutoTeamPlan({
   format: "TEAM_VS_TEAM",
   candidates: context.candidates,
   teams: context.teams,
});
```

UI: the challenge hero banner (`challenge-hero-banner.tsx`) renders the admin-only
"Auto Create Teams" button (data-testid `hero-auto-team-button`) and opens
`AutoTeamModal` (`auto-team-modal.tsx`). `TEAM_VS_TEAM` renders the member x
preset matrix: one row per unassigned candidate sorted by weekly target
(descending, then participantId), with columns `Member | Weekly target | Daily
target | Recent battles` plus one column per preset. Each preset header shows
its balance chip and team average weekly targets; member cells show that
candidate's team for each option. Team dots use the configured `Team.color` via
the shared palette helper, falling back to a deterministic palette entry when
unset.

`DUOS` instead renders up to three selectable preset buttons and compact pair
cards, avoiding the wide member matrix. Each pair card shows the team's configured
color and name, both members' weekly and daily targets, and their average weekly
target. The summary reports the pair count and the range of pair-average weekly
targets. Selecting either a matrix header or Duo preset button updates the
selection; "Apply Preset N" applies it via `applyAutoTeamPresetAction`. When the
roster becomes complete the modal closes and `auto-team-announcement-toast.tsx`
shows a top-right Sonner toast (`auto-team-announcement-toast`,
`auto-team-announcement-toast-card`, `auto-team-announcement-toast-countdown`,
`auto-team-announcement-toast-accept`, `auto-team-announcement-toast-decline`)
with a live countdown and Accept/Decline actions. Reopening the modal while a
pending announcement exists re-emits that toast but still renders the normal
preset flow. The Manage tab also offers an admin-confirmed bulk reset that
moves assigned participants to the unassigned roster without deleting teams or
changing logs, targets, goals, or challenge enrollment; a successful reset
also deletes any pending team-formation outbox row and dismisses the active
toast.

Tests: `apps/web/features/challenges/domain/auto-team-creation.test.ts`,
`apps/web/features/challenges/data/auto-team.repository.test.ts`,
`apps/web/features/challenges/api/auto-team.actions.test.ts`,
`apps/web/features/challenges/presentation/auto-team-modal.test.tsx`, and
updates to `challenge-hero-banner.test.tsx`.

## 5. Security & Authorization Rules

- All server actions require an admin session (`requireAdminUser`).
- Only admins see the button; `SOLOS` never shows it.
- The history query is server-side and batched by candidate user IDs. It excludes the current challenge, withdrawn participants, deleted challenges, and unlocked results. Internal user IDs are not returned in `AutoTeamCandidateInput`.
- The apply path locks the `Challenge` row `FOR UPDATE` and re-validates state; a stale preset (participant already assigned, challenge completed/locked) throws and rolls back.
- `acceptTeamFormationAnnouncementAction` is admin-gated and re-validates a complete active roster before clearing `acceptReadyAt`; Accept is allowed immediately during the countdown, and incomplete rosters delete the stale pending announcement row. `declineTeamFormationAnnouncementAction` is admin-gated and converts the pending unclaimed row into a `SKIPPED` tombstone (`Declined by admin`) that holds the dedupe key; the tombstone can be retried from delivery history, which rebuilds the latest template payload and sends it.
- Capacity limits (`maxMembers`) are enforced before any write.
- Bulk reset is admin-only and locks/revalidates the challenge before clearing assignments. It deletes pending unclaimed team-formation outbox rows and declined tombstones in the same transaction, skips participants already unassigned, and records one challenge-scoped `ROSTER_RESET` audit event including grouped prior assignments and the count. Results-locked challenges reject the reset.
- Tasker only claims pending unclaimed rows whose `acceptReadyAt` is null or in the past, so accepted rows send on the next poll and expired countdowns auto-send without an admin action.

## 6. Feature Lifecycle & Decommissioning

Dormant → Targeted Beta (feature flag not used; no flag) → Global GA (manual release) → Decommission & Prune: remove the domain module, repository, actions, modal, button, tests, audit actionType, and this document.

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
- `DUOS`: unassigned participants are sorted by caliber and paired
  highest-with-lowest, keeping pair averages close.
- `SOLOS`: no button, no presets.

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
   - `TEAM_VS_TEAM`: presets from up to 3 deduplicated strategies (`greedyLeastLoaded`, `snakeDraft`, `reverseFill`); a strategy is skipped when it would exceed a team's `maxMembers`.
   - `DUOS`: one preset; pairs are `[ordered[lo], ordered[hi]]` (two-pointer), each pair placed on the first team with capacity for 2 more; an odd leftover (the median) stays unassigned.

The repository fetches eligible history for all candidate users in one query. It excludes the current challenge, withdrawn participants, deleted challenges, and challenges without `resultsLockedAt`. It uses each challenge's locked daily/target cap snapshots; only legacy null snapshots fall back to `getEffectiveYptSettings()`. User IDs are used only for this server-side grouping and are not included in the client candidate model.

Errors: `AutoTeamCreationError` with codes `SOLOS_NOT_SUPPORTED`, `TEAM_COUNT_INVALID`.

## 3. Database Persistence Models

No schema or migration change. History reads the existing `ChallengeParticipant`, `DailyStudyLog`, and `Challenge` records plus `lockedMaxCountedDailyStudySeconds` and `lockedCapChallengeHoursAtTarget` snapshots.

- `ChallengeParticipant.teamId` is updated to the preset's team for each assigned participant.
- One `recordAuditEvent` per assigned participant: actionType `ROSTER_AUTO_ASSIGNED`, targetEntityType `PARTICIPANT`, previousValue `{ teamId: null }`, newValue `{ teamId }`.

## 4. Developer & Operator Usage Guide

Server actions (admin-gated via `requireAdminUser`):

```ts
// Load presets for the modal
const result = await getAutoTeamPresetsAction({ challengeId });
if (result.ok && result.data) {
   // result.data.presets: AutoTeamPreset[]
   // result.data.candidates: AutoTeamCandidateInput[] (for display names)
}

// Apply a selected preset
const applied = await applyAutoTeamPresetAction({
   challengeId,
   presetIndex: 0,
});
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
`AutoTeamModal` (`auto-team-modal.tsx`). Preset proposals are stacked vertically,
without horizontal scrolling. Each proposal compares team rosters in a responsive
grid: teams stack on narrow screens, split into two columns from `sm`, and use up
to three columns on very wide screens. Each participant card shows weekly and
daily targets, the historical daily average when available, and recent battle
count. A separate expandable disclosure shows up to three recent battle titles,
dates, counted study total, and average daily study. The disclosure stays outside
the `aria-pressed` preset-selection button to keep interactive markup valid. Each
team's average weekly target remains visible for comparison; applying a preset
uses `applyAutoTeamPresetAction`.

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
- Capacity limits (`maxMembers`) are enforced before any write.

## 6. Feature Lifecycle & Decommissioning

Dormant → Targeted Beta (feature flag not used; no flag) → Global GA (manual release) → Decommission & Prune: remove the domain module, repository, actions, modal, button, tests, audit actionType, and this document.

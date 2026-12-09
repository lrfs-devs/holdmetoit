# Auto Team Creation (Issue #160 / KAN-22)

## 1. Executive Summary & Scope

Admins can sort unassigned participants into teams from the challenge header
(the challenge hero banner). A "Auto Create Teams" button is rendered only for
admins and only for challenges whose format is `TEAM_VS_TEAM` or `DUOS`
(`SOLOS` hides the feature). The button is hidden once the challenge is
`COMPLETED` or its results are locked.

Behavior by format (see the issue comments):

- `TEAM_VS_TEAM`: presets are generated over the wizard-created team rosters
  (2-3 teams). Up to 3 unique balanced rosters are offered; each strategy
  balances total declared target hours (`targetSeconds`). The admin picks
  one, then can adjust manually via the roster editor.
- `DUOS`: unassigned participants are paired largest-with-smallest by
  declared target hours, keeping pair averages close (duos are scored by the
  average of the two partners).
- `SOLOS`: no button, no presets.

Only unassigned participants (`teamId == null`, not withdrawn) are considered;
already-assigned participants are never touched.

## 2. Domain State Machine & Decisions

Pure logic lives in `apps/web/features/challenges/domain/auto-team-creation.ts` (Law L7: no framework imports).

Key functions:

- `isAutoTeamFormatSupported(format)` — only `TEAM_VS_TEAM` | `DUOS`.
- `canAutoCreateTeams({ status, resultsLockedAt })` — true while the challenge is not `COMPLETED` and results are not locked.
- `selectAutoTeamCandidates(rows)` — filters to unassigned, non-withdrawn participants.
- `buildAutoTeamPlan({ format, candidates, teams })` — returns `AutoTeamPreset[]`.
   - `TEAM_VS_TEAM`: presets from up to 3 deduplicated strategies (`greedyLeastLoaded`, `snakeDraft`, `reverseFill`); a strategy is skipped when it would exceed a team's `maxMembers`.
   - `DUOS`: one preset; pairs are `[ordered[lo], ordered[hi]]` (two-pointer), each pair placed on the first team with capacity for 2 more; an odd leftover (the median) stays unassigned.

Errors: `AutoTeamCreationError` with codes `SOLOS_NOT_SUPPORTED`, `TEAM_COUNT_INVALID`.

## 3. Database Persistence Models

No schema change, no migration.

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
`AutoTeamModal` (`auto-team-modal.tsx`). Preset choices are arranged horizontally
(with horizontal scrolling on narrow screens). Each preset shows its team rosters
as horizontal cards, listing every assigned participant's target in `HH:MM:SS`
and the team's average target, rounded to the nearest second. The selected preset
is applied via `applyAutoTeamPresetAction`.

Tests: `apps/web/features/challenges/domain/auto-team-creation.test.ts`,
`apps/web/features/challenges/data/auto-team.repository.test.ts`,
`apps/web/features/challenges/api/auto-team.actions.test.ts`,
`apps/web/features/challenges/presentation/auto-team-modal.test.tsx`, and
updates to `challenge-hero-banner.test.tsx`.

## 5. Security & Authorization Rules

- All server actions require an admin session (`requireAdminUser`).
- Only admins see the button; `SOLOS` never shows it.
- The apply path locks the `Challenge` row `FOR UPDATE` and re-validates state; a stale preset (participant already assigned, challenge completed/locked) throws and rolls back.
- Capacity limits (`maxMembers`) are enforced before any write.

## 6. Feature Lifecycle & Decommissioning

Dormant → Targeted Beta (feature flag not used; no flag) → Global GA (manual release) → Decommission & Prune: remove the domain module, repository, actions, modal, button, tests, audit actionType, and this document.

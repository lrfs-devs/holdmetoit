# Yearly Wrapped 2026 — implementation plan

[GitHub issue #101](https://github.com/lrfs-devs/holdmetoit/issues/101) · All five phases implemented for [PR #343](https://github.com/lrfs-devs/holdmetoit/pull/343) · Available December 11 UTC logs preserved and reconciled · Feature disabled by default

Give each member a private, replayable story about the work they logged across HoldMeToIt challenges. The platform is only a few months old. Celebrate the time we can see and leave room for the work we can't.

## December 20 personal highlights

Time and heatmap now include cumulative milestones and a weekday distribution. The finale includes a personal closing line and a separate owner-only portrait download. See [rules and verification](../yearly-wrapped/README.md#study-rhythm-milestones-and-portrait-export).

## Implementation order

Follow the five feature phases below in dependency order. This file supersedes the dated delivery sequence in #101. The release agreement defines runtime behavior only.

| Phase | Feature                                      | Demonstrable result                                               |
| ----- | -------------------------------------------- | ----------------------------------------------------------------- |
| 1     | Annual statistics and evidence               | Reproducible member and community facts from one cutoff source    |
| 2     | Private editions and replay data             | A signed-in member can retrieve only their own frozen edition     |
| 3     | Desktop story player and personalized scenes | A complete, navigable story that adapts to the member’s history   |
| 4     | Sound design and PNG downloads               | Synchronized audio and faithful local downloads for every scene   |
| 5     | Home promotion, Profile archive and rollout  | Members discover, replay and retain access to the correct edition |

**Next step.** Listen on headphones and phone speakers, confirm CI and finish peer review on PR #343. Before rollout, recheck aggregate evidence using the [operator guide](../yearly-wrapped/README.md). Production migration, publication and enablement remain separate.

**At each handoff.** Check off only verified items. Record the tests run, unresolved risks and next unchecked task in `HANDOFF.md`. Keep the player behind the existing feature flag system. Proposed paths below are relative to `apps/web/features/yearly-wrapped/` unless a repository path is shown. Do not change the existing Challenge Wrapped lifecycle.

## Pre-merge improvements for PR #343

**2026-12-15 · Implemented after localhost review.** Physical listening checks remain open. The seven changes take precedence over the original Phase 3–5 checklists, which record the first implementation. Keep the December 11 cutoff, frozen scoring rules, owner-only access and Challenge Wrapped unchanged.

- [x] **1. Simplify the heatmap.** Remove the Leave key, slash, tooltip and spoken category from the player, finale and PNGs. Render covered dates without credited time as No log. Preserve intensity for positive days and dim dates outside coverage. Keep leave exclusions in the underlying calculations.
- [x] **2. Put the member in the story.** Prefer the signed-in owner’s current Discord profile picture wherever the mascot represented them, including the greeting, personality reveal and finale. Resolve it at replay time. Use a framed monogram if unavailable or unsafe to embed. Test failed loads and PNG export without exposing an avatar URL in frozen facts.
- [x] **3. Retire the punishment PFP slide.** Remove the side-quest joke for everyone, including members with recorded punishments. Remove its cue, skip control and export path. Verify contiguous progress, navigation and download numbering with a previously eligible fixture.
- [x] **4. Show the member’s share of study time.** Compute 100 × personal credited seconds / community credited seconds in the domain layer. Show both clocks, active member count and a labeled proportional bar. For example, 2h out of 80h reads “You contributed 2.50% of all study time.” Round only for display, show <0.01% for tiny positive shares and omit the comparison for zero or privacy-suppressed totals. Make the settled PNG and spoken summary equally informative.
- [x] **5. Make the finale worth saving.** Frame the portrait in a gold halo beside the name, year and earned tag. Lead with the study clock, then show active days, longest streak and best day with date and duration above a miniature heatmap. For a single day, feature that date once and omit redundant stats. Finish with a short light sweep, settle to a static card and hold. Keep the cutoff legible and controls outside the PNG.
- [ ] **6. Give the soundtrack a stronger arc.** Start with a warm melodic loop, build a rhythmic layer through milestones and resolve the opening melody in a short finale chord. Try soft pitched calendar taps, a rising comeback cue and a distinct tag reveal. Crossfade cleanly, keep cues audible above the music and avoid repetitive ticks. Listen on headphones and phone speakers. Verify mute, pause, back, replay, tab hiding and silent fallback.
- [x] **7. Broaden personality tags.** Evaluate specific patterns before broad streak and fallback rules. Try Weekend Warrior (at least 4 active days and 60% of credited seconds on weekends), Three-Month Regular (activity in all three covered months) and Double Take (two distinct best days tied on positive seconds). Give each a distinct icon, accent, line and supporting stat. Preserve a meaningful short-history tag. Compare anonymous tag counts before and after across eligible histories, check for unreachable tags and tune overlapping rules if one label dominates. Lock deterministic tie-breaks and test threshold boundaries and replay consistency.

**Verification.** Edge passed both Home and Profile journeys and 28 playback-to-PNG comparisons at 1366px and 360px. Audio controls and silent fallback passed. A full 360px run found signal in every scene, including through a 300–3400 Hz filter, with no sampled clipping. The context suspended on the finale. Headphones and phone speakers still need a listening pass.

In the December 15 legacy badge check, 49 positive histories qualified. Steady Spark moved from 41 to 16. Double Take matched 14 and Three-Month Regular matched 11. Pathfinder stayed at 7 and First Chapter at 1. No history met the Weekend Warrior, Comeback Kid, Goal Getter or Study Buddy thresholds, even before priority filtering. Synthetic tests exercise all nine tags. The separate Study Buddies slide uses the matching-date rule in §09b and does not affect ranked badges.

**Review follow-up.** A successful access check restores focus to the previously focused player control. A failed Profile History snapshot can be retried in place or by reselecting the challenge. Regression tests cover both cases. See the handoff for the latest verification results.

## How to resume a phase in a fresh session

1. Read the repository instructions, current handoff, release agreement and the chosen phase. Check Git status and inspect existing files before editing. A proposed path here is a starting point. Reuse an equivalent implementation if one has landed.
2. Compare the prior phase’s actual types, tests and outputs to the inputs below. Resolve a missing dependency with a focused fix or synthetic fixture. Do not invent historical data or mark an unverified dependency complete.
3. Work through the phase's file checklist, run its tests and complete the shared verification and handoff steps at the end of this document. Keep unrelated changes separate. Implement only the requested phase unless explicitly asked to continue.
4. The user-approved scope and release window are fixed. File names, thresholds, dimensions and timing below are proposed v1 defaults. Record any necessary adjustments and their test impact in the handoff.

**First command for orientation** — `git status -sb`, followed by `git log -n 3 --oneline`. Current application code lives under `apps/web`. Shared configuration and Prisma live outside the feature directory. This document specifies future work and does not establish that any files, data captures, flags or migrations already exist.

## Release agreement

| Milestone       | 2026 edition                                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Data            | From the first available 2026 activity through **December 11, 2026 inclusive**. Show “Recorded on HoldMeToIt through Dec 11, 2026” on the opening and final cards. No Christmas refresh or year-end backfill. |
| Launch          | **Christmas Eve, December 24, 2026**. Feature a prominent, dismissible “Play your 2026 Wrapped” card on Home for 14 calendar days, through January 6 inclusive. No forced playback.                           |
| Archive         | Available from launch in the member’s own **Profile → Wrapped**. From January 7, 2027 the Home card disappears. Replay and download remain available permanently by year, newest first.                       |
| Time convention | UTC data cutoff at 2026-12-12T00:00:00Z. Use the verified December 11 scoped export. Launch uses UTC. Home promotion expiry stays in Asia/Kolkata.                                                            |
| Scope           | Yearly Wrapped only. One anonymous community slide within the personal story. Preserve existing Challenge Wrapped, its popup, feedback and seen state.                                                        |

### Scope boundaries

Defer changes to Challenge Wrapped, all-time stories, standalone community Wrapped, public galleries, card customization, multiple formats and year-over-year comparisons. Keep productive hour, morning/night type and longest uninterrupted session on the backlog until real session timing exists. Daily totals and submission timestamps cannot establish them.

## Phase 1 — Annual statistics and evidence

**Goal.** Produce a repeatable annual report from dated records. A reviewer should be able to reproduce every figure before any UI exists.

### 1.1 Establish the cutoff source

**December 13 decision.** Freeze the available study logs through December 11 UTC using the private scoped SQL export. The restored report reconciled against the source. See [operator instructions](../yearly-wrapped/README.md).

1. Before building the player, arrange an authorized, access-controlled cutoff snapshot or confirm a restorable point-in-time source with the database operator. Record source time, time zone, earliest reliable coverage date, daily cap, row counts and edition ID. Never put production rows or backups in Git. This plan does not perform a database export.
2. Use the intersection of the calendar year and available records. For 2026 the stored date range is `2026-01-01 <= logDate < 2026-12-12`. For actual timestamps use the corresponding half-open interval in the agreed edition zone. A late edit to a Dec 10 log is different from a Dec 12 study day. Only data present at the cutoff belongs in the snapshot.
3. If the exact source is unavailable, identify which facts are reconstructible from trusted history. A mutable row’s current value or `updatedAt` alone cannot recover an earlier value. Do not silently substitute the launch database. Flag any uncertainty in the headline time before publishing.
4. Prepare synthetic fixtures for no activity, one day, solo, repeated teammates, overlapping events, leave, a comeback, a tie, a pardoned result and a long history. Include long display names, missing images and mixed scripts.

### 1.2 Build two separate calculations

- Use integer seconds and the authoritative study-hours rule for dates in scope. Exclude deleted challenges, leave and nonpositive logs. Apply the edition’s captured daily cap and take the maximum eligible duration per member per calendar date across challenges. Build totals, heatmap, streaks and community sums from that same daily series. A 3h and 5h overlap contributes 5h.
- Count study activity through Dec 11 even in ongoing challenges. Count final outcomes only for eligible non-withdrawn participants in challenges locked by the cutoff. Use locked scoring settings, final team assignments, tie rules and pardons. Do not infer missing results from today's status.
- Never use a current live query to silently rewrite a published edition. Freeze versioned per-member facts and the anonymous community aggregate together. Restrict personal playback, archive and download data to the signed-in owner. Recheck teammate visibility on replay and before export.
- Where historical evidence is incomplete, omit the claim. Keep short histories short. A single day deserves a real card. For zero eligible activity, offer a kind empty state with a way to find challenges. Avoid invented percentiles, extrapolated annual totals and participation rates over dates before launch.

- **Annual effort** uses one credited day per member, even if that day appears in multiple challenges. Preserve both the date key and its coverage state. Do not truncate annual effort at a challenge target.
- **Event outcomes** use each challenge’s own locked scoring, roster and leave rules. A log may contribute to two event outcomes while contributing only once to annual time. Consult `apps/web/features/leaderboard/domain/{leaderboard,deficit}.ts` and `apps/web/features/accountability/domain/punishment.ts`. Never recompute an official verdict from a yearly streak or a catch-up graph.

Keep the new slice in `apps/web/features/yearly-wrapped/{domain,data,api,presentation}`. Read in batches through Prisma. Keep calculations in pure TypeScript and pass date keys, cap settings and inputs explicitly. Reuse the logic in `study-logs/data/study-hours.repository.ts` via a tested pure helper or parity tests. Its lifetime query alone cannot supply a dated edition. The current `participant-stats/data/global-profile.repository.ts` adds overlapping durations for the heatmap, so build the annual heatmap from the annual series. Leave unrelated profile behavior alone.

| Metric                | Proposed implementation and guard                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coverage and activity | Begin the visible grid at the first recorded membership or study month within platform coverage. Dim pre-coverage and post-cutoff dates. A positive credited day takes precedence over a leave entry from another challenge. Unlogged days are unknown effort.                                                                                                                                                                                                                                                               |
| Study run and peaks   | Reuse `calculateStudyStreaks` with unique positive date keys and the edition reference date. Count consecutive calendar dates. Find a maximum rolling seven-calendar-day sum within coverage. Break equal peaks by earliest start. Use one best day for shorter spans.                                                                                                                                                                                                                                                       |
| Challenges            | Count distinct valid events with participation evidence in the window. Distinguish joined, studied in and completed. Keep valid logged effort before withdrawal. Omit withdrawn participants from competitive results. For events crossing the start of the year, count only in-year study days and omit full-event claims without full evidence.                                                                                                                                                                            |
| Goals and tasks       | Count positive declared targets met under settled scoring rules. Use challenge-linked weekly tasks only where the task set and completion at lock are verifiable. Omit a percentage for an empty denominator. Do not conflate an hours target with a saved verdict.                                                                                                                                                                                                                                                          |
| Comeback              | For each fully evidenced locked event with a reached target, build daily credited totals under that event’s rules. Compare cumulative credit to proportional target pace at each eligible day end before finish. Reuse the challenge day and leave rules. Compute gap as max(0, floor(target seconds × elapsed eligible days / total eligible days) − cumulative credit). Choose the largest positive recovered gap, then earliest finish, then stable event ID. Label it “behind pace”, separate from total remaining time. |
| Teammates             | Count distinct eligible locked challenges on the same team in the saved roster. Exclude self, solo, unassigned, withdrawn, late and deleted teams. Verify names on every read and export. Keep competitive outcomes subject to independent lock-time proof.                                                                                                                                                                                                                                                                  |
| Team and outcomes     | Use final standings and `PunishmentRecord` as of cutoff. Tied leaders share first place. No team defeat for solo or unassigned participants. Skip uncertain, excused or pardoned results. Keep punishment counts out of the story.                                                                                                                                                                                                                                                                                           |
| Growth                | Require two non-overlapping cohorts of three comparable completed events. Compare seconds per eligible challenge day across first and latest cohorts. Omit percentage growth for a zero baseline. Use a real milestone if the comparison adds little.                                                                                                                                                                                                                                                                        |
| Community             | Sum the member-day series once per member. Count distinct contributing members. Suppress any tiny breakdown that could disclose another person’s data. Show only whole-community totals and the viewer’s own time.                                                                                                                                                                                                                                                                                                           |

**Worked test** — A four-day event has a 12h target and daily credits of 1h, 2h, 4h and 5h. After day two the member had 3h against a 6h pace, with 9h remaining. The story celebrates a 3h recovery and a 12h finish. It makes no claim about tasks or the team result.

### 1.3 Deliver the facts contract

1. In `data/annual-source.repository.ts`, select only required columns from the approved source. Batch by stable identifiers, include the complete team context for settled standings and avoid one query per member. Normalize dates once at the boundary.
2. In `domain/annual-facts.ts`, define the edition context, daily series, challenge facts and optional highlights. Represent unknown facts separately from measured zero. Return the same result for any input ordering. Extract recovery and team selectors into tested helpers.
3. In `domain/community-facts.ts`, aggregate the completed member summaries once. Keep the anonymous output separate from the private member facts. Include no user IDs in public-facing aggregate fields. Avoid small subgroup comparisons.
4. Supply named synthetic fixtures for later player, export and archive tests. Keep stable expected values independent of the implementation. No framework, ORM or validation library imports in domain code.

### 1.4 Shared v1 contracts

Keep these pure shapes in `domain/annual.types.ts`. Treat day keys as validated Gregorian YYYY-MM-DD and timestamp strings as ISO instants. Store integer seconds. Use `formatSecondsToClock` at the display boundary, including totals above 99 hours. Fields marked nullable mean “evidence unavailable”. Empty arrays and zero mean verified absence.

```ts
type DayKey = string;
type EditionConfig = {
   year: number;
   zone: string;
   coverageStart: DayKey;
   through: DayKey;
   releaseAt: string;
   homeUntilExclusive: string;
   dailyCapSeconds: number;
   rulesVersion: 1;
   templateVersion: 1;
};
type Day = {
   date: DayKey;
   state: "credited" | "leave" | "no-log";
   seconds: number;
};
type ChallengeFact = {
   key: string;
   title: string;
   start: DayKey;
   end: DayKey;
   studied: boolean;
   result: "open" | "withdrawn" | "locked" | "unknown";
   targetMet: boolean | null;
   team: "won" | "shared-first" | "other" | "none" | null;
   tasks: { done: number; total: number } | null;
};
type Recovery = {
   challengeKey: string;
   gapDate: DayKey;
   gapSeconds: number;
   targetSeconds: number;
   points: { date: DayKey; paceSeconds: number; creditedSeconds: number }[];
};
type MemberFactsV1 = {
   days: Day[];
   totalSeconds: number;
   activeDays: number;
   longestRun: number;
   bestDay: Day | null;
   bestWeek: { start: DayKey; end: DayKey; seconds: number } | null;
   events: ChallengeFact[];
   targetsMet: number;
   verifiedTasksDone: number | null;
   recoveryCount: number;
   bestRecovery: Recovery | null;
   partners: { memberRef: string; sharedEventKeys: string[] }[];
   unpardonedCount: number | null;
   growth: { firstDailySeconds: number; latestDailySeconds: number } | null;
};
type CommunityV1 = { totalSeconds: number; activeMembers: number };
```

Keep internal member and event keys on the server. Map event keys to local ordinal tokens before the player receives them. Derive the display name from the current owner profile with a neutral “you” fallback. Missing or deleted artwork never invalidates time. Use a text treatment if no safe banner exists. Do not freeze avatar URLs or peer names into the facts.

### 1.5 Deterministic extraction order

- [x] Create `domain/annual.types.ts`, `domain/annual-facts.ts`, `domain/recovery.ts`, `domain/team-highlights.ts`, `domain/community-facts.ts` and colocated Vitest tests. Use `data/annual-source.repository.ts` for reads and `test/fixtures.ts` for synthetic input. Avoid auth, network calls and writes in the domain.
- [x] Reject malformed date keys, unsafe integer values or missing cap configuration at validation. Treat zero, negative or leave records as ineligible, retaining a leave marker where supported. Use the final stored override for a participant/date exactly once. A leave day breaks a consecutive logged-day streak without implying a failed commitment.
- [x] For each member, generate a continuous day series from the later of coverage start and first evidenced membership/activity through the cutoff. Pad earlier calendar cells visually outside the series. Rank equal best days by earliest date. A best week requires seven dates and positive credit. Rank equal weeks by earliest start.
- [x] Sort evidenced events by start and stable key. Separate events with credited study from mere enrollment. Check the evidence for targets, tasks, standings and comebacks independently. Count social matches from saved rosters of eligible locked events. Deduplicate shared event keys per partner. Select ties by shared count, then stable key, but describe tied leaders together. Validate team winners against `resolveWinningTeamIds`. Never infer punishments from team placement.
- [x] Use the existing event scoring helpers with captured lock settings to build recovery points. Keep the earliest equal peak gap within one event. Count qualifying events once. If the eligible-day denominator, historical cap, target or complete day sequence is unavailable, omit that event from recovery candidates.
- [x] For growth use six distinct settled events of the same format and comparable day rules with no overlapping dates across compared events. Take the earliest and latest three. Divide each cohort's credited seconds by its total eligible challenge days, flooring once. Suppress the comparison if either cohort lacks evidence, the baseline is zero or the latest value is no higher.
- [x] Build the community sum from distinct positive-time contributors. Do not give a zero-time owner a fabricated story. For a cohort of fewer than three contributors, show a general thank-you and the viewer's contribution without revealing a second person's time by subtraction.

### 1.6 Golden fixtures and expected outputs

Keep the following cases independent unless explicitly combined. Assert exact values before applying display formatting.

| Test               | Synthetic evidence                                                                                                | Expected result                                                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Overlap and cap    | A has 3h and 5h on Dec 8, 16h on Dec 9 with a 14h cap, leave Dec 10 and 1 second Dec 11. B logs 2h and C logs 1h. | A has 68,401s, 3 days, longest run 2, best Dec 9. Community 79,201s across 3 members. A sees 19:00:01.                                    |
| Boundary           | One second dated Dec 11, 4h dated Dec 12, an edit after cutoff to an earlier row                                  | Only the original cutoff value and the one eligible second count. Never infer an earlier value from the edit alone.                       |
| Recovery           | The four-day 12h example above                                                                                    | Cumulative hours [1,3,7,12], pace [3,6,9,12], gap 10,800s on day two, one recovery. Replace final 5h with 4h and the recovery disappears. |
| Ties               | Two teams finish at 10h each. A solo has no team. A pardon exists.                                                | Both teams share first, solo has no team result, pardon adds zero to the unpardoned count.                                                |
| Growth             | Three two-day events totaling 18h and three two-day events totaling 24h                                           | Daily values 10,800s and 14,400s. With only five events the comparison is null.                                                           |
| Sparse history     | One 17-minute day, no locked event                                                                                | 1,020s, one active day, one-day run, no weekly peak or outcome claims.                                                                    |
| Empty and ordering | Zero eligible activity, then a shuffled copy of the overlap fixture                                               | Empty state for the former. Identical ordered facts and community totals for the latter.                                                  |

### Phase 1 completion checks

- [x] Verify the cutoff, caps, overrides, date overlaps, deleted records, leave, withdrawal, active events and events spanning the year boundary. Confirm 3h + 5h on one date yields 5h and one active day.
- [x] Verify the 12h comeback above, ties for best day, equal team totals, solo, missing task history and pardons. A target reached on a losing team is still a reached hours target.
- [x] Sum the daily credits and compare against the member total and community contribution. Verify no duplicate members across input batches.
- [x] Pass the versioned facts shape, synthetic fixtures, evidence limitations and reconciliation results to Phase 2. No production snapshot is claimed by these tests.

## Phase 2 — Private editions and replay data

**Input.** Phase 1 facts and source metadata. **Goal.** Let the player request a stable edition by year without returning other members’ records or querying mutable history on each replay.

### 2.1 Persist and publish safely

- Proposed Prisma design in `packages/database/prisma/schema.prisma`. One current published revision per year stores coverage, cutoff, launch, Home expiry, rules/template versions, source metadata, anonymous totals and publication state. A member snapshot keyed uniquely by edition and user stores validated facts, a story rules version and minimal references for permitted shared identities. Index owner lookups and honor account deletion. No raw logs, task text, pardon reasons or audio files in snapshots.
- Build drafts idempotently in batches from the preserved source. Validate totals and counts before publishing atomically. Separate draft generation from release visibility. Never rebuild on page load. Retain versioned renderers, copy, icons and audio fallbacks for historical replay. An explicit audited correction can replace a bad edition without silently switching to live data.
- Resolve the actor using the existing Discord session on the server. Accept a year, derive the owner from the session, validate the payload with Zod and return only that owner’s permitted scene data. No shared page cache. Apply current roster visibility before sending identity fields. A privacy change may remove a name on replay without changing a count.
- Test repeat generation, failed batches, concurrent reads, unauthorized requests and a second year. Keep Challenge Wrapped’s `isWrappedSeen` and `isFeedbackFilled` untouched.

Use a draft → validated → published workflow. Keep publication status separate from the launch timestamp. A failed or interrupted build stays invisible. Make retries replace or resume only the same draft and verify source identity before reusing a batch. Validate snapshot schema, membership counts, totals and version support before switching the published edition in a transaction. Prevent concurrent runs from creating two active editions for the same year. Include a migration and a documented dry run against synthetic records. Do not apply production migrations during development.

### 2.2 Define server access

| Proposed operation                | Result                                                                                       | Required behavior                                                                                                      |
| --------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `listMyWrappedYears()`            | Published years with display metadata                                                        | Newest first, no future drafts, no scene payloads                                                                      |
| `getMyWrapped(year)`              | Owner-safe facts, anonymous totals, coverage, template version and permitted identity fields | Validate year, session, flag, publication and launch on every call. Resolve year and session owner in the same lookup. |
| `refreshMyWrappedForExport(year)` | Current permitted card inputs                                                                | Reuse the same owner and privacy checks. If access is lost, cancel the download.                                       |
| `dismissMyWrappedPromotion(year)` | Acknowledgement                                                                              | Idempotent per owner and year. Store separately from immutable facts. Archive access is unaffected.                    |

Implement reads in `data/edition.repository.ts` and session-bound actions in `api/edition.actions.ts`. Validate inputs and stored JSON at the boundary. Never accept a user ID from the browser for owner selection. Return a safe unavailable result for unauthorized or nonexistent editions. Differentiate empty history from transient failure for the owner. Exclude private facts from shared caches, logs, analytics and session replay capture. Remove identifiers before serializing an anonymous teammate fallback.

### 2.3 Proposed persistence contract

Add the following models and reverse relations to `packages/database/prisma/schema.prisma`. Use the repository's existing ID convention. Keep the current published revision readable while preparing a correction.

```prisma
enum WrappedEditionState {
  DRAFT
  VALIDATED
  PUBLISHED
  SUPERSEDED
}

model YearlyWrappedEdition {
  id             String              @id @default(cuid())
  year           Int
  revision       Int                 @default(1)
  state          WrappedEditionState @default(DRAFT)
  sourceRef      String
  sourceAsOf     DateTime
  coverageStart  DateTime            @db.Date
  through        DateTime            @db.Date
  zone           String
  releaseAt      DateTime
  homeUntil      DateTime
  dailyCapSeconds Int
  rulesVersion   Int
  templateVersion Int
  community      Json?
  expectedCount  Int
  publishedAt    DateTime?
  createdAt      DateTime            @default(now())
  snapshots      YearlyWrappedSnapshot[]

  @@unique([year, revision])
  @@index([state, year])
}

model YearlyWrappedSnapshot {
  editionId String
  userId    String
  facts     Json
  edition   YearlyWrappedEdition @relation(fields: [editionId], references: [id], onDelete: Cascade)
  user      User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([editionId, userId])
  @@index([userId, editionId])
}

model YearlyWrappedDismissal {
  userId      String
  year        Int
  dismissedAt DateTime @default(now())
  user        User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([userId, year])
}
```

Add `yearlyWrappedSnapshots YearlyWrappedSnapshot[]` and `yearlyWrappedDismissals YearlyWrappedDismissal[]` to User. Include a PostgreSQL partial unique index on year where state is PUBLISHED in the migration. Check positive caps, valid coverage and chronological release bounds. `sourceRef` is a nonsecret identifier for the approved evidence set. Keep credentials, connection strings and backup contents out of it. Dismissals persist across corrections. Current account deletion cascades through owned rows. Remove or anonymize stale peer references under the existing deletion workflow and never resolve a missing peer to another account.

### 2.4 Generation and correction runbook

- [x] Implement `data/edition-builder.ts`, `data/edition.repository.ts`, `api/edition.schemas.ts`, `api/edition.actions.ts` and a server-only operator entry point following repository script conventions. Register `yearlyWrapped: "yearly_wrapped_v1"` in `apps/web/features/feature-flags/domain/feature-flag-keys.ts` and `packages/database/prisma/seed-feature-flags.ts`. Seed disabled with an empty update on conflict. Test that reseeding preserves operator selections.
- [x] Give the operator explicit modes for dry run, generate, validate and publish. Default to a read-only dry run. Require year, revision and source reference for writes. No web endpoint for running arbitrary generation. Use existing authorized operator access and audit identity. Refuse an unverified cutoff, invalid edition window or production target inferred from a test command.
- [x] Compute the expected eligible owner set and community values from the same immutable source. Batch in stable user ID order. Upsert each eligible member once into the draft, recording progress only after the batch commits. Resume by checking source, version and keys. Do not increment totals on retries.
- [x] Compare exact eligible keys, not just row counts. Validate every payload, re-sum integer credits, compare source totals, reject duplicates and verify no post-cutoff inputs. Transition only a complete draft to VALIDATED. Treat failure as a diagnostic with no partial availability.
- [x] In one transaction, lock or conditionally update the validated revision, retire any previous published revision, then publish the new one. Reject a stale revision or changed source. Use the existing audit mechanism for actor, year, revision, action, counts and result. Test transaction rollback before enabling real publication. A corrected edition requires the same validation and an explicit audit reason.

### 2.5 API result and access matrix

```ts
type PartnerCard = { sharedCount: number; name?: string; avatar?: string };
type StoryPayload = {
   edition: EditionConfig;
   revision: number;
   ownerName: string;
   ownerImage?: string | null; // Current profile, resolved for this replay only.
   facts: Omit<MemberFactsV1, "partners"> & { partners: PartnerCard[] };
   community: CommunityV1 | null;
};
type ReadResult<T> =
   { kind: "ready"; data: T } | { kind: "empty" | "unavailable" | "retry" };
type YearEntry = { year: number; through: DayKey; revision: number };
```

`listMyWrappedYears` returns `ReadResult<YearEntry[]>`. Both read and export refresh return `ReadResult<StoryPayload>`. Dismissal returns `ReadResult<true>`. Add a lightweight server-only Home selector returning an eligible year or null, without loading the story on Home. A successful read includes only display-safe event keys and authorized assets. If identity access is uncertain, aggregate anonymous partners and omit names, initials, URLs and identifying metadata. Set community to null for suppressed cohorts.

| Caller or condition                                | List and play                                            | Export refresh                                 | Dismiss                          |
| -------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------- | -------------------------------- |
| Signed out, flag disabled or invalid year          | Unavailable                                              | Unavailable                                    | No write                         |
| Signed-in owner, released snapshot                 | Own published years and selected edition                 | Recheck session, year, revision and visibility | Upsert own active promotion only |
| Owner, no eligible history                         | Empty list state or no matching edition                  | No card                                        | No write                         |
| Member, host or admin requesting a different owner | Reject supplied owner IDs, never return peer data        | Deny                                           | No write                         |
| Draft, future or superseded edition                | Exclude from list, no direct access                      | Deny                                           | No write                         |
| Revoked peer visibility                            | Redacted scene, unchanged verified count                 | Return same redaction                          | Unaffected                       |
| Expired session or storage error                   | Clear old payload and distinguish unavailable from retry | Abort stale export                             | No false success                 |

**Phase boundary.** Expose the contract behind the disabled flag. Home placement, public rollout and production publication wait for Phase 5.

### Phase 2 completion checks

- [x] Prove a failed batch cannot leak partial data. Repeat the same input without duplicating rows. Confirm an older fixture still renders its original facts after editing live logs and creating the next year.
- [x] Test signed-out, owner, other member, host and admin requests. Elevated profile access alone must never unlock someone else’s personal story. Test changed roster privacy and deleted accounts.
- [x] Test disabled flag, unreleased year, missing facts, invalid schema, unsupported version and database timeout. Preserve retryability without switching to live profile data.
- [x] Hand Phase 3 a working owner-only read path and sanitized fixtures with full, sparse, anonymous and unavailable variants.

## Phase 3 — Desktop story player and personalized scenes

**Input.** The sanitized edition from Phase 2. **Goal.** Play a complete story from a private preview without depending on Home integration, audio or the download implementation.

### 3.1 Compose a deterministic story

In `domain/story.ts`, map owner-safe facts to an ordered list of typed scenes. Give each scene a stable ID, title, visible copy, formatted values, chart or illustration inputs, accessible summary, duration and named animation cues. Derive the list from the edition’s versioned rules. No random copy, client-side refetches for calculations or hard-coded example statistics. Keep presentation components free of scoring math.

Aim for 12–15 scenes and about 60–90 seconds for a full story. Let the evidence determine the length. **Prioritize the animated heatmap, comeback, teammates, personality and finale.** The examples below describe behavior. All displayed numbers must come from the viewer’s edition.

#### 01 · Opening · `opening` · 4s

- **Intent and inputs** — Welcome. Use ownerName, year, first covered month and through date.
- **Example** — “{name}, here’s what we recorded together.”
- **Layout** — Large year left, greeting and owner portrait right. Stack year above greeting on narrow screens.
- **Motion and sound** — Fade in the year, then draw the coverage underline at 0.8s. Soft opening tone.
- **Fallback** — Use “Your 2026 Wrapped” if the name is absent. Always include the cutoff caption.
- **PNG** — Year, greeting, owner portrait and full coverage caption.

#### 02 · Time logged · `time` · 5s

- **Intent and inputs** — Give effort a sense of scale. Use totalSeconds.
- **Example** — “You logged {clock} on HoldMeToIt.”
- **Layout** — Center a wide tabular clock with a small caption below. Scale long hour counts to fit a single line.
- **Motion and sound** — Count to the exact value by 2s, then hold. One soft landing sound.
- **Fallback** — Skip zero-time stories at entry. Use the exact clock even for one second.
- **PNG** — Full final clock, unit context and year.

#### 03 · Challenge journey · `journey` · 5s

- **Intent and inputs** — Recall familiar events. Use events sorted by start, studied flag, title and dated participation.
- **Example** — “You studied in {n} challenges.”
- **Layout** — Run a horizontal timeline across the stage with up to three titled markers. Stack on mobile. Select first, middle and latest without repeats.
- **Motion and sound** — Reveal markers left to right over 2s with a light page cue.
- **Fallback** — Use singular copy for one studied event. Fall back to text for missing imagery. Omit if no event is evidenced.
- **PNG** — Selected titles and dates with the true studied-event count.

#### 04 · Animated heatmap · `heatmap` · 7s

- **Intent and inputs** — Make repeated effort visible. Use days, bestDay, activeDays and longestRun.
- **Example** — “{n} days with study time recorded.”
- **Layout** — Use a wide calendar with a right-hand summary and labeled intensity legend. On mobile wrap month blocks into rows with the summary above. Never require horizontal scrolling.
- **Motion and sound** — Sweep across chronological weeks from 0.4–3s, settle on the best date at 3.5s, then reveal the run. Use two soft pitched taps.
- **Fallback** — Dim outside-coverage cells. Use one No log style for all covered days without credit. For one recorded day spotlight its date and duration without a streak comparison.
- **PNG** — Fully lit grid, legend, active count and dated highlight. No reliance on hover.

#### 05 · Peak stretch · `peak` · 5s

- **Intent and inputs** — Celebrate a concrete high point. Use bestWeek or bestDay.
- **Example** — “Your strongest seven-day window” or “A day to remember”
- **Layout** — Place a seven-column chart next to a large total and exact date range. Move chart below the number on mobile.
- **Motion and sound** — Grow columns over 1.5s, reveal the sum at 2s with one tick.
- **Fallback** — Label as a seven-day window, never imply a daily streak. For shorter spans use a day only if not already highlighted.
- **PNG** — Range, total and all seven bars or the dated single-day treatment.

#### 06 · Personal records · `records` · 5s

- **Intent and inputs** — Show variety. Use Unused best day, longest run, best week or active-day total.
- **Example** — “A few moments worth keeping.”
- **Layout** — Use two or three typographic tiles in one row. Stack compact tiles on mobile.
- **Motion and sound** — Reveal tiles 0.4s apart with one light accent on the last.
- **Fallback** — Fold one remaining fact into Peak. Omit if there are no distinct facts.
- **PNG** — All eligible tiles and their units.

#### 07 · Commitments · `commitments` · 5s

- **Intent and inputs** — Recognize follow-through. Use targetsMet, verifiedTasksDone and verified event denominators.
- **Example** — “You reached {n} targets.” or “You checked off {n} challenge tasks.”
- **Layout** — Use a checkmark and two aligned counts. Stack on mobile. Use a ratio only when all relevant outcomes are known.
- **Motion and sound** — Trace one checkmark, then reveal counts by 1.8s. Gentle confirmation cue.
- **Fallback** — Skip unknown or zero-only achievements. Never read out private task text or call target achievement a saved verdict.
- **PNG** — Legible counts with precise labels and any verified denominator.

#### 08 · Comeback · `comeback` · 7s

- **Intent and inputs** — Relive a specific recovery. Use bestRecovery, matching event title, gapDate, gapSeconds and cumulative points.
- **Example** — “At {event}, you were {gap} behind pace. You reached {target}.”
- **Layout** — Use a wide line chart with solid credit, dashed pace and a gap annotation. Place text above a shorter chart on mobile.
- **Motion and sound** — Draw to the gap by 2s, hold 1s, then complete the line by 5s. Rise softly as the target is reached.
- **Fallback** — If there is no valid recovery, use a verified steady finish with no deficit language or omit. Never invent a late-night session.
- **PNG** — Both labeled series, date, peak gap, finish and target. Keep all callouts clear of the lines.

#### 09 · Teammates · `teammates` · 6s

- **Intent and inputs** — Celebrate shared history. Use sanitized partners, sharedCount and permitted names or avatars.
- **Example** — “You and {name} teamed up {n} times.”
- **Layout** — Group up to three avatar circles around the shared count. Use one compact row over the caption on mobile.
- **Motion and sound** — Bring circles together by 1.5s and reveal the count at 2s with a soft paired cue.
- **Fallback** — For tied leaders celebrate the group. If identity is hidden use “You shared {n} challenges with a teammate.” Use a neutral icon. Omit for solo-only history.
- **PNG** — Current authorized names, visible icons and shared counts. Never include private peer time.

#### 09b · Study buddies · `buddies` · 6s

1. Build pairs from the saved rosters of finished challenges. Later edits prevent a claim about the final standings. Label the source on the teammate slide.
2. For each pair intersect positive, non-leave UTC dates inside each shared challenge, then union across challenges. Freeze only the best count and tied peer positions when at least three dates match.
3. Show the pairwise count with up to three permitted names and Discord portraits, total tie size and anonymous fallback. Never claim simultaneous sessions. Recheck visibility before saving the PNG.
4. Reconcile the offline report against independent aggregate counts, verify old editions still replay and test the mobile and desktop player before generating a new draft.

#### 10 · Team moments · `team` · 4s

- **Intent and inputs** — Mark a shared result. Use verified won or shared-first events.
- **Example** — “Your team shared first place in {event}.”
- **Layout** — Use one oversized placement mark and event title with a small supporting result. Stack the title on mobile.
- **Motion and sound** — Ease in the result stamp at 1s with a light accent.
- **Fallback** — Describe outright wins separately. Skip other, uncertain or unassigned results.
- **PNG** — Exact event title and win or draw wording.

<!-- Scene 11 retired. Keep remaining scene IDs stable and number visible slides dynamically. -->

#### 12 · Growth · `growth` · 5s

- **Intent and inputs** — Reflect on a verified change. Use growth.firstDailySeconds and growth.latestDailySeconds.
- **Example** — “Your logged time per challenge day grew from {first} to {latest}.”
- **Layout** — Align two bars to the same baseline with cohort labels. Use stacked horizontal bars on mobile.
- **Motion and sound** — Reveal first and latest 0.5s apart with a quiet rise.
- **Fallback** — Require both comparable cohorts. Use an unused positive milestone or omit for sparse or declining records.
- **PNG** — Both exact clocks and the first-three/latest-three labels.

#### 13 · Personality reveal · `personality` · 7s

- **Intent and inputs** — Give the member a recognizable keepsake. Use the frozen primary title, supporting evidence, eligible community count and up to two secondary titles.
- **Example** — “{title}” plus the line and evidence defined below
- **Layout** — Place a framed owner portrait left of the title and evidence. Put the badge above text on mobile.
- **Motion and sound** — Reveal the silhouette at 0.5s, resolve the badge at 2s and show the reason at 3s. One brief chord.
- **Fallback** — Use First Chapter or Pathfinder where appropriate. Use initials if the portrait fails.
- **PNG** — Include the settled badge, evidence, visible sharing count and secondary titles with their descriptions and stats.

#### 14 · Community moment · `together` · 5s

- **Intent and inputs** — Connect individual effort to the group. Use community.totalSeconds, community.activeMembers and own totalSeconds.
- **Example** — “Together we logged {communityClock}. You contributed {ownClock} ({share}%).”
- **Layout** — Show the percentage above a proportional bar and two labeled totals. Stack the totals for mobile.
- **Motion and sound** — Fill the bar to the exact share over 1.5s. Lower the backing loop.
- **Fallback** — For a suppressed cohort show “Thanks for studying with us” and own time only. No participant names or ranks.
- **PNG** — Community and personal totals, share and active count when allowed. Never include other people’s identities.

#### 15 · Final keepsake · `finale` · hold

- **Intent and inputs** — Leave the viewer with something worth saving. Use year, ownerName, totalSeconds, activeDays, personality, days, through, longestRun and bestDay.
- **Example** — “{name} · {year} on HoldMeToIt”
- **Layout** — Frame the portrait beside the name and tag. Stack the clock, active days, longest streak and dated best clock above a miniature heatmap.
- **Motion and sound** — Settle all content within 2s, fade the backing to silence and hold indefinitely. No automatic restart.
- **Fallback** — Show just the date and clock for a single day. Exclude punishment details and peer names.
- **PNG** — All final facts, display name, year and cutoff caption. Replay, close and download remain outside the artwork.

### 3.2 Build the five signature moments

Implement the five priority scenes first. Then compose the rest from the story table. Use deterministic selectors and copy templates. Always recalculate progress after filtering. Avoid consecutive scenes repeating the same fact.

| Highlight   | Direction                                                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Heatmap     | Sweep across the actual recorded months. End on a static grid with dates, legend and a readable summary.                        |
| Comeback    | Draw the pace line and actual line. Pause at the gap, then reveal the finish. Use labels and line styles as well as color.      |
| Teammates   | Bring minimal avatar circles together around the shared count. Use initials or an anonymous group icon when appropriate.        |
| Personality | Frame the owner portrait with a distinct icon and accent per tag. No generated artwork per member.                              |
| Finale      | Echo the opening motif. Let the big time figure settle over a miniature heatmap. Keep the card on screen until replay or close. |

For one logged day, try greeting → credited time → first day highlight → First Chapter → community → finale. For a solo history, remove teammate and team moments. If a skip leaves only one meaningful fact, combine scenes. No filler, zero-filled annual calendar, or implication that life outside the platform was idle.

### 3.3 Implement the player

- Design for desktop first. Use a wide responsive Obsidian stage, bold tabular numbers, restrained color, clear focus and simple reusable SVGs. Keep a single composition legible at 360px. Avoid a narrow phone frame on desktop.
- Prototype the heatmap, with year and scene progress along the top, a wide chart and large number in the center, and persistent navigation below. At small widths stack the copy and visual. Keep buttons reachable at 360px and at desktop zoom.
- Give the player one timeline for animation, progress and sound. Pause on tab hide, stop on exit and restore focus to the launch button. Ignore navigation shortcuts when a focused control owns the key. Support manual reading and reduced motion with the complete result visible.
- Build an accessible static scene representation shared by playback and the Phase 4 PNG output. Prove the most difficult asset path early, including safe same-origin imagery, fonts, missing avatars and browser canvas restrictions. Do not add a screenshot dependency.
- Provide a loading skeleton, no-activity message and recoverable retry state. Do not expose another user’s previous scene while loading.

- Keep `presentation/yearly-wrapped-player.tsx` responsible for controls and focus. Put individual scene renderers under `presentation/scenes/`. Separate the artwork from the surrounding control bar so it can be rendered as a still.
- Model loading, empty, error, playing, paused, finished and closed states. Previous and next cancel old timers, clamp navigation to valid indices and reset the new scene’s elapsed time. Replay starts at the beginning. Close cancels callbacks and clears session-specific data.
- Use arrow keys, Space, Escape, labeled buttons and touch controls. Give the dialog an accessible name, confine keyboard focus while open, and announce the current scene once. Avoid announcing each counter tick. Under reduced motion, show the settled frame and allow manual advance.
- Expose scene-entry, milestone, pause, seek, exit and settled-frame hooks for Phase 4. Never wait for an audio asset to start a scene.

### 3.4 Personality selector and eligibility tests

For new snapshots follow [ranked personalities](../yearly-wrapped/README.md#ranked-personalities). The following first-match rules and tests apply only to legacy snapshots without a badge assignment. Treat each recovery as one distinct qualifying challenge. Keep saved mascot preferences untouched.

| Priority | Condition                                       | Title and sample line                              | Evidence                     |
| -------- | ----------------------------------------------- | -------------------------------------------------- | ---------------------------- |
| 1        | 1–2 active days                                 | First Chapter · “This is where your story starts.” | First logged date            |
| 2        | At least 2 recoveries                           | Comeback Kid · “You found a way back on pace.”     | Number of recovered events   |
| 3        | At least 4 days and 60% of time on UTC weekends | Weekend Warrior · “You made weekends count.”       | Weekend clock                |
| 4        | At least two dates tied at the positive maximum | Double Take · “You matched your best day.”         | Count and duration           |
| 5        | Credited activity in three months               | Three-Month Regular · “You kept coming back.”      | Three active months          |
| 6        | Run of at least 7 days                          | Steady Spark · “One day at a time adds up.”        | Longest run                  |
| 7        | At least 3 verified targets met                 | Goal Getter · “You followed through.”              | Targets reached              |
| 8        | Same teammate in at least 3 verified events     | Study Buddy · “You made it a team effort.”         | Shared count only            |
| 9        | Remaining positive-time histories               | Pathfinder · “You found your own rhythm.”          | Best recorded date and clock |

Zero activity bypasses personality selection. Assert two versus three days, one versus two recoveries, six versus seven consecutive days, two versus three goals or shared events, and overlapping qualifications. A member with two recoveries and a seven-day run gets Comeback Kid. Changing a peer’s visibility must never change a verified shared count. Cover singular grammar and non-Latin names.

### 3.5 Player architecture and transitions

- [x] Implement `domain/personality.ts`, `domain/story.ts`, `domain/scene.types.ts`, `presentation/use-story-player.ts`, `presentation/yearly-wrapped-player.tsx` and `presentation/scenes/`. Create one renderer per distinct layout. Share the title, numeric, calendar, chart, badge and footer primitives. Colocate selector, reducer and component tests.
- [x] Use a discriminated union keyed by the stable scene IDs above. Each scene carries only its required display inputs, timing, accessibility summary and allowed cues. Use a versioned registry keyed by template version. Resolve unsupported versions to a retryable unavailable state, never a redesigned old story.
- [x] For the full sequence, budget 76 seconds before the finale. Include a 200ms fade-in and a 200ms fade-out within each timed scene. A direction change cancels pending animations before the next frame. Hide controls from exported artwork. If a user pauses halfway, preserve their exact position until resume or explicit download.
- [x] Desktop default is a centered 16:9 artwork area with a persistent progress strip above and controls below. Constrain by both available width and viewport height. On narrow layouts below 768px use a 4:5 artboard, with stacked charts and controls wrapping outside it. Use semantic design tokens and high-contrast tabular numerals. Limit visible titles to two lines using a measured safe abbreviation for overflow. Keep full accessible labels.
- [x] The heatmap uses the existing intensity primitives in `apps/web/features/participant-stats/domain/study-heatmap.ts` only where compatible with the edition window. Do not fill the year with blank months. Distinguish unlogged, outside-coverage and positive intensity with text or pattern. Provide a compact mobile grid for longer editions.
- [x] Before returning the scene list, suppress adjacent duplicate highlights, resolve singular/plural copy, compute progress from emitted scenes, and always retain opening and finale for eligible stories. An owner with one short log can receive opening → time → one-day heatmap → personality → together → finale. Never pad to 12 with empty slides.

| Event                               | Required transition and assertion                                                                                       |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Play                                | Load owner-safe data, then play scene zero once. Announce title and position.                                           |
| Pause or tab hidden                 | Freeze elapsed time and cues. Returning to a hidden tab stays paused until explicit resume.                             |
| Next, back or timed advance         | Cancel old frame and cue handles. Set the next valid index once, reset elapsed time and retain manual pause preference. |
| Reduced motion                      | Start in manual mode with complete stills. Keep all controls available without automatic motion.                        |
| Download                            | Capture the active identity and render the settled frame. Stay paused for resume afterward.                             |
| Finale or replay                    | Hold the last scene indefinitely. Replay clears transient timers and starts over with the same edition.                 |
| Close, session change or route exit | Cancel animation, audio and pending export. Clear sensitive state and restore focus when the launcher still exists.     |

### Phase 3 completion checks

- [x] Verify full, first-day, solo, no-recovery, no-team, anonymous-team, no-roast and empty fixtures. Check personality boundaries, rule precedence, scene count, final card and progress after filtering.
- [x] Review every slide’s copy for unsupported claims. The heatmap, comeback, teammates, personality and finale each have a tested alternate state.
- [x] Test keyboard-only and pointer navigation, rapid skips, hidden tabs, close/reopen, reduced motion, long names, zoom, retry and expired sessions. Inspect 1366×768, 1920×1080 and 360px layouts.
- [x] Hand Phase 4 the player, the settled artwork renderer and a fixture gallery covering every eligible scene and fallback.

## Phase 4 — Sound design and PNG downloads

**Input.** Phase 3 scene IDs, cues and settled artwork. **Goal.** Enhance playback without distracting from the numbers and give every scene one reliable local save action.

### 4.1 Synchronize the soundtrack

- Make sound effects the focus. Use a few soft ticks for the heatmap, a rising cue for a comeback and a short reveal chord for the personality. Use quiet backing loops that fit the scene. Start audio only with user interaction, remember mute and stop sound on close.

| Scene group                    | Effects                                             | Backing                                 |
| ------------------------------ | --------------------------------------------------- | --------------------------------------- |
| Opening, total, journey        | Soft entry and a single counter landing             | Quiet, warm loop                        |
| Heatmap, peak, records         | A small number of spaced ticks and a soft highlight | Same loop, no restart per card          |
| Commitments, comeback, teams   | Gentle rise at the recovery point or shared reveal  | Crossfade to a slightly brighter loop   |
| Growth and reflective moments  | Neutral or silent, never a failure buzzer           | Lower the backing level                 |
| Personality, community, finale | Short reveal chord, then a clean ending             | Resolve and fade out on the final frame |

In `presentation/use-wrapped-audio.ts`, subscribe to the existing player timeline. Initialize on the Play gesture, cancel scheduled cues on skip or close, suspend on pause, and resume from the correct position without replaying past cues. Persist the mute preference without storing personal facts. Document audio provenance and provide a silent fallback for loading, decoding and autoplay failures.

### 4.2 Save the visible scene

- **Every displayed slide can be downloaded.** One click saves the current card as a PNG with its visible text and art, excluding playback controls. No card builder, format picker, public links or automatic posting. Keep downloads local.

- Pair scene entry and milestone events with a small set of reusable effects. Limit repeated ticks, fade between a calm and an upbeat backing loop and keep music quieter than cues. Use original or cleared assets, native browser audio, and lazy loading. Ensure there is no sound overlap on rapid navigation. Silent playback must work if audio is blocked.
- On download, pause and settle the current scene to its readable end frame. Recheck permission for any shared identities, refresh the visible card if redaction is needed, await fonts and images, then export that same composition at high resolution. Keep its aspect ratio. Suggested filename is `holdmetoit-2026-08-comeback.png`. No hidden text, playback chrome, audio or private metadata.
- No upload or link creation. Provide an inline retry for export failure. Test actual browser PNGs, including charts, long names, missing assets and reduced motion.

In `presentation/download-scene.ts`, capture the selected scene ID and edition version before asynchronous work. Prevent duplicate saves while pending. Abort if the viewer, edition or active scene changes. Use the same layout and typography as playback, render to an origin-safe canvas with a bounded high-resolution scale, encode a PNG blob and revoke the object URL after use. If an image cannot load, display the same fallback in the player and PNG. Never export stale cached identities if permission refresh fails. Return to the same scene with a clear resume option.

### 4.3 Audio timing and asset contract

- [x] Define a small cue registry in `presentation/audio-cues.ts` and a single player-owned audio controller in `presentation/use-wrapped-audio.ts`. Keep original or licensed loops under `apps/web/public/yearly-wrapped/v1/` with source and use rights documented. Prefer native Web Audio for short synthesized ticks, chimes and rises. Do not add an audio service.
- [x] Use two backing loops at most. Start the warm loop on opening, crossfade over 600ms to the brighter loop at the first eligible comeback or team scene, and return to quiet backing for reflective scenes. Determine the correct loop directly from the new scene on backward navigation. Start the finale fade immediately and reach silence by 2s.
- [x] Use separate master, effects and backing gain controls. Start conservatively with effects at 0.3 and backing at 0.08 of normalized source amplitude. Audition and balance before release. Mute both via one remembered setting. Never override browser or system volume.
- [x] Key scheduled cues by playback instance, scene and cue ID. On pause remember elapsed time. On resume schedule only remaining cues. On replay get a new instance. Test fake clocks at cue boundaries and verify zero remaining sources after unmount. Silent or missing audio must never change scene duration.

### 4.4 Shared rendering and export contract

- [x] Use `presentation/scene-artwork.tsx`, `presentation/download-scene.ts` and a shared layout model. Keep coordinates, line breaks, chart labels and settled colors in one place. Prefer a self-contained SVG artboard with native text and paths, accessible DOM controls outside it and a text summary for assistive technology. Avoid HTML embedded in SVG. Preserve the terminal frame when changing between preview and download.
- [x] Default output is 1920×1080 for the wide stage and 1080×1350 for the narrow stage. Choose by the currently displayed layout, never ask the user for a format. Use a fixed viewBox and scale without cropping. If export hits memory limits, retry once at half resolution with the same aspect ratio. Preserve the visible background.
- [x] Resolve permitted images before rendering. Inline only already-authorized same-origin or CORS-readable image data. Use the same drawn fallback for remote failures on screen and in the still. Inline computed token values and available fonts for serialization. Verify text metrics and glyph fallback in a real browser. No arbitrary remote URL proxy or new dependency.
- [x] On click, capture year, revision, scene ID, index and layout. Pause, refresh permissions, reconcile the visible frame, serialize a clean artwork copy, decode it and use canvas `toBlob` with `image/png`. Abort on a stale request, lost authorization, changed revision or a removed scene. Remove offscreen resources and object URLs on success, failure and unmount.
- [x] Use the current position in the filtered sequence for the two-digit filename index. Never use display names or task text in filenames. Announce “Preparing image”, then success or an actionable retry.
- [x] Add `apps/web/e2e/yearly-wrapped-export.spec.ts` with actual browser downloads. Assert PNG signature, dimensions, nonblank content, a single file per action and visual parity against the settled frame. Use mocked clocks and controlled assets for deterministic screenshots. Unit DOM tests alone cannot verify canvas output.

**Scope limit.** No download history, recording, streaming, public sharing API, social composer or additional card layouts.

### Phase 4 completion checks

- [x] Verify silent mode, preference persistence, blocked playback, rapid scene changes and repeated replays. No overlapping cues, ticking after close, or music while the tab is hidden.
- [x] Compare real browser PNGs against every settled scene, including the redacted teammate card. Check fonts, aspect ratio, chart labels, clipping and missing assets on desktop and mobile.
- [x] Simulate permission changes, session expiry, slow images, failed encoding, repeated clicks and close during export. Confirm retry preserves position and that no upload occurs.
- [x] Hand Phase 5 a fully interactive story with verified sound, complete silent playback and an export test for each scene type.

## Phase 5 — Home promotion, Profile archive and rollout

**Input.** A verified edition, complete player and working downloads. **Goal.** Make the story discoverable during the promotion and privately replayable from the archive afterward.

### 5.1 Integrate entry points

1. Verify the Phase 2 Yearly Wrapped key in `apps/web/features/feature-flags/domain/feature-flag-keys.ts`. Evaluate it with `isFeatureEnabled` server-side. Keep it disabled by default until preview checks pass. Restrict prelaunch preview to synthetic fixtures or authorized operators reviewing aggregate validation results.
2. In `apps/web/app/page.tsx` and `apps/web/features/study-logs/presentation/home-cockpit-view.tsx`, request only eligibility and promotion metadata. Load the player and full edition on demand. An unavailable Wrapped must not break study logging or the existing challenge notification.
3. Extend `apps/web/features/participant-stats/presentation/global-profile-view.tsx` with an owner-only Wrapped tab. Handle the tab type, URL parsing, tab changes, browser history and narrow layouts. Verify `apps/web/app/profile/page.tsx` preserves `?tab=wrapped` through the canonical profile redirect. A non-owner opening that URL should see a safe permitted tab without an archive request.
4. Use the same launcher from Home and Profile. List editions newest first, show coverage and replay, and give empty, loading and retry states. Keep the year selection stable on return. Dismissing the Home card must never consume a Challenge Wrapped notification.

| Condition                           | Home                                  | Own Profile                            |
| ----------------------------------- | ------------------------------------- | -------------------------------------- |
| Flag off, signed out or unpublished | No promotion                          | No protected edition data              |
| Before launch                       | Countdown only when enabled (planned) | No unreleased year                     |
| Live promotion and eligible         | Play or dismiss                       | Replay and download                    |
| Dismissed or promotion expired      | Hidden                                | Replay and download                    |
| No eligible activity                | No empty promotional card             | Encouraging empty state or prior years |
| New edition published               | Only the eligible current promotion   | All accessible years, newest first     |

Use server time and the configured half-open promotion interval. Test the actual launch and expiry instants with an injected clock, including clients in different time zones. Expiration needs no manual removal or deletion job.

### 5.2 Rehearse release and recovery

- Gate the full release on a synthetic preview and a restricted review of the frozen edition’s aggregate checks. Test the acceptance checklist below. Run the six existing release journeys plus an annual story journey covering Home → player → PNG → close → Profile → replay.
- Run `npm run typecheck:web`, `npm run test:web`, `npm run build:web` and `npm run test:e2e:web` in the appropriate test environment. Document the shipped slice in `docs/yearly-wrapped/README.md`, align FEATURES and DESIGN, update HANDOFF and add the user-facing changelog entry at implementation time.

- Roll out behind the flag to a restricted review cohort, then eligible members. Keep operational logging to non-identifying counts and errors. If the player fails, disable the entry points and server reads through the flag, preserve stored editions and retest before re-enabling.
- Verify Home and Profile at launch, then confirm only Profile remains after the promotion. For the next annual release, supply new edition settings, retain old rendering versions and rerun historical replay tests. Never extend the 2026 cutoff automatically.

### 5.3 Files and release verification matrix

- [x] Reuse Phase 2’s canonical flag and verify its disabled seed and targeted enablement. Do not reseed over a live operator decision. Evaluate the flag on all reads and writes, including direct navigation and stale sessions.
- [x] Add `presentation/yearly-wrapped-launcher.tsx`, `presentation/wrapped-home-card.tsx` and `presentation/wrapped-archive.tsx` with colocated tests. Keep Home failure isolated to its own card. Clear optimistic dismissal on failure. Do not download scene, image or audio payloads just to display a launcher.
- [x] Extend the existing tests for `apps/web/app/page.tsx`, `apps/web/app/profile/page.tsx`, `home-cockpit-view.tsx` and `global-profile-view.tsx`. Cover username and ID fallback URLs, direct `?tab=wrapped` navigation and browser back. Keep the existing Settings mascot and challenge feedback behavior intact.
- [x] Add `apps/web/e2e/yearly-wrapped.spec.ts` using synthetic owners, a non-owner, test clock and two published years. Use the project’s isolated test database setup. Never use real personal stories as screenshots or fixture files.

Test exact instants below. Store release and expiry as instants. Keep the database date cutoff as a date, independent of browser locale.

| Scenario                   | Action                                                                   | Expected outcome                                                                     |
| -------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Former launch time         | 2026-12-23 18:30 UTC, equivalent to Dec 24 00:00 IST                     | No Home promotion, archive entry, story, export or dismissal.                        |
| Launch minus one second    | 2026-12-23 23:59:59 UTC                                                  | No 2026 entry, even with the flag on and data staged                                 |
| Launch inclusive           | 2026-12-24 00:00 UTC, equivalent to Dec 24 05:30 IST                     | Eligible owner sees Home and Profile, playback requires a click                      |
| Dismissal                  | Dismiss on Home, reload and sign in on a second browser                  | Only this owner’s 2026 promotion stays hidden. Profile replay works.                 |
| Final visible second       | 2027-01-06 23:59:59 IST                                                  | Undismissed Home entry is still available                                            |
| Expiry exclusive           | 2027-01-07 00:00 IST, equivalent to Jan 6 18:30 UTC                      | No Home card. Existing playback and permanent archive still work.                    |
| Later edition              | Publish a synthetic 2027 edition and modify live logs                    | Newest year first. 2026 retains its facts, render version and independent dismissal. |
| Session switch             | Sign out during playback or PNG preparation and sign in as another user  | No stale card, cached facts or download from the previous owner                      |
| Feature rollback           | Disable while an entry page is open, then attempt a fresh read or export | Deny access, preserve snapshots, keep normal profile and cockpit functional          |
| Concurrent challenge recap | Open an existing challenge recap and later open Yearly Wrapped           | No shared modal state, no accidental feedback submission or seen-state update        |

**Operational evidence.** Save aggregate generation counts, test environment, clock settings, supported template versions and rollback outcome in the operator notes. Keep production enablement separate from code review and deployment. A completed implementation does not authorize a production database operation or release.

### Phase 5 completion checks

- [x] Dec 11 is included and Dec 12 is excluded. Test changes after cutoff, overlapping challenges, leave, overrides, locked settings, pardons, withdrawals, ties and cross-year records.
- [x] The same facts drive every personal and community time figure. A short history produces an encouraging, nonrepetitive story. A full fixture demonstrates all five priority scenes.
- [x] Verify desktop at 1366×768 and 1920×1080, plus 360px mobile. All navigation, pause, mute, reduced motion and missing-asset recovery work without clipped controls.
- [x] Every scene saves a readable PNG matching the visible card. No hidden data or controls appear. A failed download offers retry without losing the scene.
- [x] Verify signed-out and cross-account denial, teammate redaction, loading, empty and error states. Check that one member cannot see another member’s cached edition.
- [x] Exercise Dec 23/24 and Jan 6/7 boundaries with a test clock. Replay the 2026 edition after a later edition is published. Confirm the existing Challenge Wrapped flow remains unchanged.
- [x] Before release, pass web typecheck, unit tests, production build and browser journeys. Update feature docs, handoff and changelog with shipped behavior.

**Done when** a member can launch from Home, skip or save any card, dismiss the promotion, replay from their own Profile after expiration and revisit the same 2026 facts after a later release. Record rollout status separately from implementation and test status.

### 5.4 Christmas Eve release plan

Codex works through R1–R4 in order on krish. Target R1–R2 on December 22 and R3–R4 on December 23, ahead of December 24 at 00:00 UTC. Record evidence and remaining blockers in HANDOFF.md after each phase. Continue independent checks when access is missing. Skipped checks stay open.

- [x] **R1 — Stabilize the review branch.** Inventory local edits and untracked imports, compare PR #343 with current dev and triage review threads. Preserve concurrent work in scoped commits before integrating dev. Resolve conflicts against the product spec and coordinate shared files with the countdown owner. Finish when the integrated branch typechecks and focused tests pass.
- [x] **R2 — Verify data and privacy.** Update edition.ts releaseAt to 2026-12-24T00:00:00.000Z before draft generation. Verify stored release times and test denial at the old IST launch and one second before UTC midnight, then access at UTC midnight. Rebuild a draft on a disposable database. Compare eligible counts and credited seconds with independent totals through December 11 UTC using authorized frozen data where available. Test sparse histories, ties, missing peers, revoked roster access, account switching and pre-release reads and exports. Fix discrepancies and add regression tests. Finish with reconciled aggregates and passing access tests, or flag missing source access explicitly.
- [x] **R3 — Verify playback and exports.** Exercise Home and Profile at desktop and 360px. Compare the story with downloaded PNGs, including the finale, avatar fallback and anonymous peers. Test audio, pause, replay and recovery. Fix defects and defer detailed public changelog entries until reveal. Finish with browser results and a list of any live Discord or physical listening checks that require human access.
- [ ] **R4 — Prepare PR and handoff.** Run web typecheck, full tests, production build and E2E on the final revision. Recheck review findings, update PR #343 when authorized and verify CI. Record the tested commit, aggregate checks, unresolved risks and peer approval status. Recommend release only when required checks pass and review is complete.

**Outside Codex's implementation scope**

- [ ] **Release teammate** — Own deployment, feature flags, countdown implementation and rollback. Deploy with Wrapped disabled. Support a countdown-only state before the reveal, for example “Your Wrapped unlocks in 12 hours”. Keep the archive tab for the unreleased year, playback, downloads and private stats unavailable.
- [ ] **Release teammate** — Use server time and releaseAt (December 24, 2026 at 00:00 UTC, 05:30 IST). At zero or on tab resume, recheck server eligibility, publication and rollout before replacing the countdown with Play. Test a wrong device clock, an open tab at midnight, disabled rollout and an unpublished edition. Disabling the feature must hide both countdown and player entry points.
- [ ] **Confirm the production data operator** — Generate a fresh draft with the final builder, reconcile eligible owner count and credited seconds against the verified source through December 11 UTC, validate and publish under the release controls. Hand off aggregate results only.

## Verification and handoff for every phase

Use the root workspace scripts. Start with focused tests for the current slice, then run the shared gates. If the new feature test directory exists, a targeted example is `npm run test -w @holdmetoit/web -- features/yearly-wrapped`. For a Prisma change also run `npm run db:validate` and `npm run db:generate` with the correct local configuration.

```powershell
npm run typecheck:web
npm run test:web
npm run build:web
```

For UI phases, verify loading, empty and retry states, keyboard behavior and 360px width as well as desktop. Use `npm run test:e2e:web` against the isolated E2E environment for release verification. Record failed commands and any deviations from the default test settings. Mark an unrun check as pending. Update the feature README with actual APIs, schema, decisions, operator usage, authorization and lifecycle as each slice lands. Keep shipped changelog entries separate from this plan.

### Handoff template

Copy a concise version into `HANDOFF.md` after each implementation session, pruning obsolete notes according to AGENTS.md. Do not copy private evidence into handoffs.

```md
### YYYY-MM-DD — Yearly Wrapped, phase N — feature name

- Status — pending / in progress / verified / blocked
- Completed — checked items and observable result
- Files and interfaces — key paths, version, fixture names, intentional deviations
- Verification — commands, results, viewport checks, failures and retries
- Data and rollout — synthetic or verified source, publication and flag status
- Remaining risks — unresolved evidence, missing coverage or dependencies
- Next step — first unchecked task, exact file to open and test to run
```

**Fresh-session prompt**

> Read AGENTS.md, HANDOFF.md and docs/implementation/yearly-wrapped.md. Implement Phase N only. Verify the previous phase’s contracts against the checkout, follow the feature checklist and run the applicable tests. Update the plan checkboxes and handoff with evidence. Leave production data, publication and rollout untouched unless explicitly authorized.

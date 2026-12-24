# Yearly Wrapped 2026

## Scope

Phase 1 builds a private, reproducible report for each evidenced member and a separate anonymous community total. All data dates and instants use UTC. The edition includes January 1 through December 11, 2026, limited to reliable platform coverage. Both December 12 study days and backdated entries created from December 12 onward are excluded.

Phase 2 stores private, versioned editions and exposes gated server actions. The operator runs generation offline. The December 24 launch uses midnight UTC and January 7 promotion expiry uses midnight Asia/Kolkata time, independently of the UTC cutoff.

Before publication, verify that the stored 2026 `releaseAt` equals `2026-12-24T00:00:00.000Z`. The reader rejects earlier midnight-IST revisions even after launch. Generate and validate a fresh revision from the verified export if the timestamp differs. Editing the row in place would invalidate the evidence digest.

Phase 3 adds a private player at `/wrapped/2026`. Phase 4 adds optional audio and local PNG downloads to that player. Home and the owner’s Profile now share the same on-demand player. The Challenge Wrapped lifecycle is unchanged.

## Runtime disclosure override

The stored edition `releaseAt` stays the canonical, digest-protected artifact: do not edit the row in place (it invalidates the evidence digest and `assertEdition`). To shift when participants can actually open Wrapped without regenerating or editing the edition, a DEV admin can set **Wrapped Disclosure time** in DevBoard → Platform Settings (`YptCronSettings.wrappedDisclosureAt`, a single nullable UTC instant).

- Empty / `null` (default): reads use the published edition's own `releaseAt <= now` schedule.
- Future instant: every Wrapped read (archive list, story/player and Home promotion) stays hidden until that time, even if the edition `releaseAt` has passed — the supported way to delay a reveal.
- Reached or past instant: an already-`PUBLISHED` edition is revealed immediately, including before its baked-in `releaseAt` — the supported way to advance a reveal.
- The override replaces only the time comparison in the read gate (`releaseGate` in `features/yearly-wrapped/data/edition.repository.ts`). It does not bypass the `yearly_wrapped_v1` feature flag, `PUBLISHED` state, owner/session checks, snapshot evidence validation or the separate `homeUntil` Home promotion window. A settings lookup failure fails open to the built-in edition schedule.
- Clearing the field (Reset or an empty save) returns to the edition schedule; the change is recorded in the existing Platform Settings audit log. This is a global setting (one Wrapped event per year), not per edition.

## Study rhythm, milestones and portrait export

The player derives these details during composition from ordered, deduplicated UTC days in the private edition. Existing editions require no migration or regeneration for these changes. No additional reads or writes are needed for playback.

- `reflections(days, longestRun)` in `domain/reflections.ts` counts positive days Monday through Sunday. Two logs on the same weekday in separate weeks unlock the chart. All tied leaders are highlighted equally.
- Cumulative credited seconds determine the first date each hour threshold is reached. Keep the highest crossing per date. When at least two dates qualify, show the first, middle and last distinct dates on the time card.
- The held finale prioritizes a verified comeback scene, then uses day count, streak and weekday patterns to select a closing line. No new scene or playback delay is added.
- Select **9:16** beside Replay for a local 1080×1920 PNG (540×960 on raster fallback). The top download button still saves the displayed frame. `StoryCard` receives only the finale. It includes the displayed owner portrait or monogram, badge titles, study stats, mini calendar and coverage date. No teammate fields are passed. Both downloads recheck session, owner and revision before rendering and before saving. Retry keeps the selected format. Neither uploads an image.

Run `npx playwright test -c playwright.wrapped.config.ts` in `apps/web` to exercise both PNG formats against synthetic data.

## Decisions and invariants

| Evidence                                                                          | Effect                                                                                                                                        |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing or writable restore, wrong source marker, invalid dates or mismatched cap | Reject the run. Never substitute the application database.                                                                                    |
| A pre-cutoff log edited after the cutoff                                          | Stop. Recover the earlier value from verified history before generating an edition.                                                           |
| Positive eligible time in overlapping events                                      | Take the maximum per UTC member-date after the captured daily cap. Annual credit has no target cap.                                           |
| Leave or no credit                                                                | A positive log in another event wins. Otherwise retain leave or no-log. Both break a study run.                                               |
| Open challenge or incomplete scoring evidence                                     | Preserve eligible activity. Omit competitive claims.                                                                                          |
| Withdrawal                                                                        | Keep logs created through withdrawal for annual time and the team's settled total. Exclude the former member from outcomes and partner lists. |
| Verified final results                                                            | Use the locked daily cap, target cap switch, valid teams and shared first place. Solo and unassigned members have no team outcome.            |
| Missing linked weekly history or a task changed after lock                        | Keep task counts unknown. Only verified sets contribute to the task summary.                                                                  |
| Punishment                                                                        | Require an actual record for the participant and challenge. Ignore pardons and excuses. Never infer a verdict from hours or placement.        |
| No credited activity                                                              | No story. Below three contributors suppress community figures for playback.                                                                   |

The day series starts at the first evidenced membership or activity within coverage. Unlogged dates indicate no **recorded** effort. Peaks use the earliest maximum day and rolling seven calendar dates. A comeback requires a reached target and a positive gap before the finish. For eligible day i of n the gap is the positive part of `floor(targetSeconds * i / n) - cumulativeScoredSeconds`. Recorded leave removes a day from the denominator. Late enrollment and inconsistent day sequences suppress the comparison. The largest gap wins, then earliest finish and stable event key.

Growth compares the earliest finishing three with the latest starting three non-overlapping events of the same format and scoring settings. Use total scored seconds divided by total eligible days, floored once per cohort. Prefer the most recent qualifying group before testing for improvement. Suppress a zero baseline and non-increases.

An off-window credit that could change locked scoring suppresses competitive claims without changing annual effort. Positive seconds on a leave row make competitive results uncertain for the entire event. Annual effort still excludes that row. Independently verified weekly tasks count for each non-withdrawn participant enrolled by the eligible lock, even when the event has no reliable scores. Team placement requires evidence that the roster was unchanged since lock. The social scenes describe the roster saved in the cutoff export. They make no claim about who was on the team at the moment of lock.

Exclude new signups after the cutoff only when they have no earlier logs in the edition. Re-enrollment can replace the enrollment timestamp while keeping earlier logs. Preserve those memberships in the source export and stop verification until the original membership evidence is recovered. Check that every exported log has its participant.

An update after lock can replace a participant’s target. Without a verified lock-time value, omit that member’s target result, comeback and growth comparisons. Keep annual time and independently verified task counts. Other participants with unchanged targets remain eligible for personal target results. This conservative check can also omit a target after an unrelated participant update.

## Teammates and study buddies

The offline collector in `domain/annual-facts.ts` calls `snapshotTeams` after applying the edition window and withdrawal rules. `domain/team-highlights.ts` keeps the following decisions separate from competitive scoring.

| Evidence                                                                                    | Story                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eligible lock, same valid team in the export, both enrolled by lock and still participating | Count one shared challenge per pair. Exclude solo, unassigned, withdrawn and deleted teams. Show the distinct teammate count and the largest number of shared challenges. |
| Later roster edits or incomplete score evidence                                             | Keep saved roster counts. Leave uncertain standings and wins out.                                                                                                         |
| Both teammates have positive, non-leave logs on the same UTC date inside that same event    | Count one matching day. Intersect per event first, then combine distinct dates across events. No session start times or simultaneous study are inferred.                  |
| Three or more matching days with one person                                                 | Show the highest pairwise count. Include all ties in the total and show up to three names. Different pairs can match on different dates.                                  |
| No qualifying pair                                                                          | Omit the corresponding scene. Older snapshots without social evidence keep their existing peer counts and omit the buddy scene.                                           |

The optional `social` object in `YearlyWrappedSnapshot.facts` records sorted event keys and, for a qualifying overlap, the maximum count and tied positions in the ordered `YearlyWrappedPeer` rows. Generation and replay check the index and event references. The client receives shared counts, permitted display names, inline PNGs for featured teammates and `buddyDays` for leaders. Exact overlap dates, other members’ logs, event IDs and peer positions stay off the wire. The same roster visibility check runs on open and before and after PNG rendering. A hidden name becomes anonymous without changing the counts.

After the roster check, `data/peer-portraits.ts` retrieves up to three featured profiles per social scene from the saved Discord image references on User. It fetches each distinct image once per read, outside the transaction. Only Discord CDN avatar paths are allowed. Requests use a 128px static PNG, a two-second timeout, no redirects and a 128 KiB size limit. Study Buddies places the owner portrait first beside up to three visible buddies in playback and PNG downloads. If none are visible, the neutral calendar replaces the whole group. A visible member without a usable image gets a monogram. Anonymous peers keep a neutral illustration. Photo changes depend on the last Discord profile sync. No peer OAuth credentials or URLs reach the player.

Use the existing dry run, generation, validation and publication process below. A changed source digest requires a fresh draft revision. No schema change or live-log backfill is needed. Run the PostgreSQL lifecycle and gallery checks below before release.

## Inputs and persistence

`apps/web/features/yearly-wrapped/data/annual-source.repository.ts` scans complete challenges ordered by ID in one read-only, repeatable-read transaction. The default page size is 25. Prisma reads existing tables only.

- `Challenge` supplies the interval, lock timestamp and locked scoring settings. `Team` supplies active team IDs. `ChallengeParticipant` is unique on challenge and user and supplies the roster, target, excuse and withdrawal.
- `DailyStudyLog` has an indexed date and a unique participant/date pair. Its stored duration already includes the final override. No audit delta is added. The date and creation timestamp must both precede the exclusive cutoff.
- Linked weekly `Task` rows supply status and deletion evidence, subject to the history checks above. `PunishmentRecord` is unique per challenge and participant. `YptCronSettings` supplies the source cap check against the operator record.
- Source metadata contains the edition ID, export name, actual capture time, UTC cutoff, history assertion and selected row counts. Counts describe input rows before scoring. The config records reliable coverage, cap and versions. The extractor returns a server-only map and aggregate together, without persisting either.

## Operator verification

1. Use the private `holdmetoit-wrapped-2026-12-11.sql` export and its companion `.sql.json` manifest. This is a scoped snapshot of the available records through December 11 UTC, captured after the cutoff. The regular December 11 midnight backup predates that day's activity. The export retains only the fields needed for verification and cannot establish whether earlier records were hard-deleted.
2. Compare the file's SHA-256 with the retained manifest. Load the plain SQL into a new, empty, isolated PostgreSQL database with `psql -X -v ON_ERROR_STOP=1 -f holdmetoit-wrapped-2026-12-11.sql` using the restore connection. Restrict access to authorized operators. Use a SELECT-only role for verification. Set these defaults on the **disposable restore only**, replacing the example database name. Reconnect afterward.

```sql
ALTER DATABASE wrapped_2026_restore SET holdmetoit.wrapped_source_id TO 'holdmetoit-wrapped-2026-12-11.sql';
ALTER DATABASE wrapped_2026_restore SET default_transaction_read_only TO on;
```

3. Supply the dedicated restore URL through `WRAPPED_SNAPSHOT_URL` in a private process environment. Set `WRAPPED_BACKUP_STARTED_AT` to the manifest’s `capturedAt` ISO instant, `WRAPPED_COVERAGE_START` to the earliest reliable YYYY-MM-DD within 2026, and `WRAPPED_DAILY_CAP_SECONDS` to the verified integer cap. Leave `WRAPPED_VERIFIED_TASKS` unset unless historical task membership and status at lock are independently verifiable. A current list cannot prove a task was never removed or unlinked.
4. From the repository root with dependencies installed, run the following checks.

```powershell
npm run build -w @holdmetoit/database
npm run test -w @holdmetoit/web -- features/yearly-wrapped
Push-Location apps/web
npx tsx scripts/verify-yearly-wrapped.ts
Pop-Location
```

5. Compare the reported counts, cap, coverage and aggregate with independent source controls. The social diagnostic counts active owners with any teammate, a repeat pairing, qualifying study buddies and tied study buddies. Repeat with another batch size if needed. A successful run verifies arithmetic and visible evidence. It cannot certify the absence of hard deletions or prove the provenance of a mislabeled snapshot. Keep publication blocked on any discrepancy.

## Developer contract and access

Use synthetic input in tests. The interface in `domain/annual.types.ts` distinguishes unavailable evidence (`null`) from measured zero. Member references and shared event keys stay on the server.

```ts
import { buildAnnualReport } from "@/features/yearly-wrapped/domain/annual-facts";
import { visibleCommunity } from "@/features/yearly-wrapped/domain/community-facts";
import { config, overlap } from "@/features/yearly-wrapped/test/fixtures";

const report = buildAnnualReport(config, overlap());
const example = report.members.get("A"); // 68,401 seconds
const community = visibleCommunity(report.community); // 79,201 seconds, 3 members
```

The CLI prints aggregate diagnostics only. Never put backups, connection strings, task text, private reports or user identifiers in Git, telemetry or handoffs. The restore marker protects against accidental connection mistakes. Database grants and operator authorization control access.

## Private edition storage

Migration `20261213000000_yearly_wrapped` adds four tables. Apply it through the normal approved migration process before enabling reads. Seed system flags with `npm run db:seed:flags` on the intended environment. The empty update preserves an existing rollout.

| Table                  | Contract                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| YearlyWrappedEdition   | Unique year and revision. Holds coverage, cap, UTC source capture time, nonsecret reference, SHA-256 of the normalized report and metadata, launch bounds, versions, expected owner count and anonymous community JSON. A partial unique index limits each year to one published revision. SQL checks enforce valid dates, count, cap and publication state. |
| YearlyWrappedSnapshot  | Composite edition and user key, reverse owner index and validated v1 facts JSON. Rules and template versions are shared by the edition. Owner or edition deletion cascades.                                                                                                                                                                                  |
| YearlyWrappedPeer      | Ordered by snapshot and position. Stores shared challenge keys and an indexed, nullable peer reference. Deleting a snapshot cascades. Deleting a peer sets its reference to null and preserves the count.                                                                                                                                                    |
| YearlyWrappedDismissal | Unique owner and year. Survives corrections and expires with the account.                                                                                                                                                                                                                                                                                    |

## Generate and correct an edition

The CLI runs from `apps/web`. Its default mode reads the dedicated restore only. The synthetic option needs no database and rejects all write modes.

```powershell
Push-Location apps/web
npx tsx scripts/yearly-wrapped.ts --synthetic
Pop-Location
```

Expected synthetic output is 2026, three active members and 266,400 seconds. For a real dry run, repeat the same block from the repository root, omit `--synthetic` and supply the verified restore settings above. Compare the output with independent controls before authorizing any writes.

For an approved write, supply the same restore settings plus the following private process variables. Never infer the target from the web application connection.

- `WRAPPED_TARGET_URL` selects the destination. `WRAPPED_CONFIRM_TARGET` must match its URL host including any port followed by the database path. A test process or a defined `WRAPPED_TEST_URL` blocks CLI writes.
- `WRAPPED_OPERATOR_ID` must identify the authorized operator's existing DEV user on the destination. The database credential grants write access. The operator ID attributes actions and must be supplied by the trusted operator environment.
- `WRAPPED_VERIFIED_CUTOFF` must equal `2026-12-12T00:00:00.000Z`. Set `WRAPPED_EXPECTED_COUNT` and `WRAPPED_EXPECTED_SECONDS` from independent evidence. Verify the export checksum separately. The report digest detects changes between runs, it does not authenticate the source.

Run each mode separately after checking its predecessor. These examples are for an authorized destination only.

```powershell
Push-Location apps/web
$edition = @('--year','2026','--revision','1','--source','holdmetoit-wrapped-2026-12-11.sql')
npx tsx scripts/yearly-wrapped.ts --mode generate @edition
npx tsx scripts/yearly-wrapped.ts --mode validate @edition
npx tsx scripts/yearly-wrapped.ts --mode publish @edition
Pop-Location
```

| Transition             | Guard and recovery                                                                                                                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generate → DRAFT       | Order positive-credit owners by ID. Upsert batches of 50 with peer rows in the same transaction. Committed rows record progress. Retry with identical input. A changed digest needs a fresh revision. |
| DRAFT → VALIDATED      | Recompute totals from days. Compare all keys, facts and ordered peer references with the validated source. Missing accounts or mismatched evidence block publication. Investigate before rebuilding.  |
| VALIDATED → PUBLISHED  | Repeat full verification under a per-year transaction lock. Retire the preceding revision and commit the publication and success audit together. Rollback preserves the previous edition.             |
| PUBLISHED → SUPERSEDED | For corrections use a higher revision and repeat generation and validation. Pass a nonsecret `--reason` on publish. A superseded edition cannot be reactivated.                                       |

Inspect `AuditLog` for target type `YEARLY_WRAPPED_EDITION`, operator, action, year, revision, committed count, result and correction reason. Failures during an authorized write are recorded separately after rollback when storage is available. Preflight failures have no target write.

## Read contract

```ts
// Server Component, without loading any story
import { myWrappedPromotionYear } from "@/features/yearly-wrapped/api/access";
const year = await myWrappedPromotionYear();

// Client event handlers or authenticated server callers
import {
   listMyWrappedYears,
   getMyWrapped,
   refreshMyWrappedForExport,
   dismissMyWrappedPromotion,
} from "@/features/yearly-wrapped/api/edition.actions";
// owner comes from the authenticated page that launched this view.
const archive = await listMyWrappedYears(owner);
const story = await getMyWrapped(2026, owner);
// On an explicit download request, use only the refreshed payload.
const refreshed = await refreshMyWrappedForExport(2026, owner);
// Only on explicit dismissal
const dismissed = await dismissMyWrappedPromotion(2026, owner);
```

Every call obtains the current Discord session and evaluates `yearly_wrapped_v1` for that user. The launcher passes its expected account as a guard on reads, exports and dismissal. A mismatch denies the operation. Only the session selects the owner. There is no role override, generation endpoint or shared story cache. Lists return metadata newest first. A published snapshot becomes readable at 2026-12-24 00:00 UTC. Home eligibility ends at 2027-01-06 18:30 UTC or on dismissal. The archive stays available.

Handle `ready`, `empty` (no eligible years), `unavailable` (invalid, denied or absent) and `retry` (transient failure). Clear stale data on session change, denial or failure. Cancel stale downloads on a session or revision change. Reads use one consistent database snapshot and never read live study logs. Only supported v1 payloads pass strict validation. The current roster must show both people active on the same valid team in every shared locked challenge. Otherwise only the frozen counts survive. Event keys are remapped locally, peer URLs are omitted and small communities return null. The owner’s current profile image travels in the replay response only. No URL is stored in the frozen facts.

LogRocket filters Next action requests and Flight responses across the application because actions share page URLs. The player dialog also carries `data-private` and LogRocket hides the entire `[data-yearly-wrapped]` subtree. Keep facts out of analytics, client storage and shared caches.

## Private player and artwork

The unlinked preview uses `withOwner` to gate the launcher. Signed-out and excluded users get a missing page. Only an explicit Play requests a snapshot. All edition reads still enforce the flag, owner, publication state, supported version and launch instant. No test query parameters or role exceptions exist. No database fields or route handlers were added for playback.

```tsx
// Server Component after the session and flag check
import { YearlyWrappedLauncher } from "@/features/yearly-wrapped/presentation/yearly-wrapped-launcher";
<YearlyWrappedLauncher owner={viewerId} year={2026} />;

// In a client component with a fresh, owner-authorized ReadResult<StoryPayload>
import { composeStory } from "@/features/yearly-wrapped/domain/story";
import { SceneArtwork } from "@/features/yearly-wrapped/presentation/scene-artwork";
const story = composeStory(result);
if (story.kind === "ready") {
   return <SceneArtwork scene={story.data[0]} mobile={false} />;
}
```

The viewer ID keys the client instance and checks the current session. It never selects whose story to read. The signed-in owner comes from the server session. The launcher leaves Challenge Wrapped preferences untouched. A session check runs before showing the story, on focus, on a return to the tab and on NextAuth broadcasts. Expiry, a changed session or failure removes the artwork and its accessible summary. If a session check temporarily hides the player while a control has focus, a successful check restores keyboard focus to that control. Closing unmounts the dialog, cancels callbacks and restores focus.

| State or input              | Behavior                                                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Closed → Play               | Show a skeleton. Read again on each open. Ignore late responses after unmount.                                                          |
| Empty, unavailable or retry | Offer a link to Home for an empty archive. Denied, unsupported or failed reads show a retry without previous facts.                     |
| Playing                     | One animation frame clock drives progress, scene drawing and named cues. A full 15-scene story takes 76 seconds before the finale.      |
| Space or Pause              | Keep the current frame. Space on a button activates that button. Hiding a tab pauses until explicit resume.                             |
| Arrows, Back or Next        | Reset elapsed time and invalidate the previous visit. While paused, show the complete destination still.                                |
| Reduced motion              | Start in manual mode with complete frames. Play opts into timed transitions with motion still suppressed.                               |
| Finale, Replay or Escape    | Hold the finale after two seconds. Replay starts the same edition at scene one. Close or Escape exits. Backdrop taps preserve playback. |

### Story rules and reuse

`domain/story.ts` selects the v1 template and emits a discriminated union with only the inputs each scene needs. Preserve that renderer for old editions. The calendar keeps the member's covered months, dims dates outside coverage, labels all covered zero-credit dates No log, and uses the existing intensity thresholds. The peak chart uses seven calendar days. Record tiles add the exact best clock and dated run when both are available. Recovery requires a matching settled event, a positive gap and a credited finish at or above target. Tied partners share the spotlight, with at most three names or neutral icons. Punishment counts never generate a scene.

### Ranked personalities

New editions use `assignBadges(report.members, report.config.dailyCapSeconds)` in the offline edition builder. The pure selector in `domain/achievements.ts` uses credited UTC days, including the edition cap, after leave and duplicate-day handling. Zero-credit members do not enter the comparison. No live logs, target history, team assignments or login activity are needed.

For each qualifying achievement, count members with an equal or stronger result among those meeting its evidence requirements. Smaller counts win. Both streak tiers share one ranking, so a 14-day streak also counts ahead of a 7-day streak. Equal counts follow this table from top to bottom. Keep the strongest title and up to two more distinct titles. There is no randomness or quota.

| Title                      | Evidence and ranking measure                                                                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unstoppable                | Longest streak of at least 14 days                                                                                                                                                      |
| Rising Star                | Median of the last five active days exceeds the first five by at least 90 minutes. Requires ten distinct days.                                                                          |
| Metronome                  | Lowest population standard deviation divided by mean, at most 35%. Requires seven active days and fewer than half at the cap.                                                           |
| Marathoner                 | Total time of at least 250 hours                                                                                                                                                        |
| Heavy Hitter               | At least ten days with ten hours or more                                                                                                                                                |
| Powerhouse                 | Mean of at least nine hours over seven or more active days                                                                                                                              |
| Mainstay                   | At least 30 active days                                                                                                                                                                 |
| Weekend Warrior            | Mean time on active weekend days exceeds active weekdays by at least one hour. Requires three weekend days and five weekdays.                                                           |
| Limit Breaker              | Best day of at least eight hours and at least 1.75 times the median across five or more active days. Rank by ratio.                                                                     |
| Phoenix                    | After three active days and at least 14 calendar days without credit, count active days in the first seven days back. Best return week needs at least five. This measures logging only. |
| Three-Month Regular        | At least five active days in each of three months. Rank by the third highest monthly day count.                                                                                         |
| Steady Spark               | Longest streak of seven to thirteen days                                                                                                                                                |
| First Chapter / Pathfinder | With no matches, use First Chapter for one or two active days and Pathfinder otherwise.                                                                                                 |

Generation saves `facts.badge` in the existing private snapshot JSON with version 2, primary, secondary and the number of members assigned the same primary title. This count differs from the number who qualified. Below three active members the count is null. No other member’s results or rankings are sent to the player. Validation and publication compare the full stored rows with the deterministic output. Reads check the title list against the owner's evidence and the count against edition size. Playback, accessible summaries and PNGs share the same assignment. The player resolves each secondary title against the same achievement catalogue as the primary badge. It shows the icon, description and supporting stat in assignment order without storing extra copy.

Deploy the compatible reader before generating new snapshots. Regenerate an unpublished draft before validation. For a validated or published edition follow the correction workflow with a new revision. Existing snapshots without a badge keep the original first-match selector. To roll back after publication, retain a reader that understands both payloads and use the release controls. An older strict reader will reject the new JSON. Keep the legacy selector while those archives are supported.

### Scene artwork

`SceneArtwork` renders a native SVG in a 1200×675 or 400×500 viewBox. Omit `elapsed` for a still. The opening, badge and finale use a common portrait. After a successful owner-only story read, `getMyWrapped` checks Discord through the linked OAuth account. The existing OAuth service can refresh expired credentials. If the lookup fails or takes longer than 1.5 seconds, playback uses the saved profile. No portrait is written to the snapshot. This applies to Home and archived years. Export rechecks access without repeating the lookup. The client requests a default Discord avatar or a static 512px custom image from the Discord avatar CDN with anonymous CORS and no referrer. It re-encodes the decoded image as a PNG in memory. Unsupported sources, failed decoding, timeout and tainted canvas fall back to a framed monogram. Replay resolves the profile again.

The community scene requires at least three active members and a valid positive total. Its bar uses the exact personal fraction. The spoken and printed percentage uses two decimal places or <0.01% for smaller positive shares. The finale shows the study clock, logged days, longest streak, dated best clock and miniature calendar. A single active day gets one clock and date. The light sweep ends before the static hold.

### Sound and local downloads

The player owns a single Web Audio controller. Opening the dialog initializes it from a gesture when sound is enabled. The first playing frame requests two local WAV files. The only saved sound setting is `hmt:yearly-wrapped:muted` (1 for muted). Blocked storage, an unavailable audio context, a missing track or a failed decode cannot hold up playback.

Both eight-second loops in `apps/web/public/yearly-wrapped/v1/` are original HoldMeToIt music created for use and redistribution with the app. The generator uses pure oscillators and contains the entire score. There are no third-party samples. To reproduce both files, run `npx tsx scripts/generate-wrapped-music.ts` from `apps/web`. The effects in `audio-cues.ts` use Web Audio oscillators. Audition the mix on speakers and headphones before rollout.

| Playback event        | Effect                                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Entry or seek         | Cancel old voices, start a new visit and select the destination mix. The warm and bright loops stay synchronized across cards.                         |
| Play or resume        | Resume the clock from the recorded position. Blend in the rhythm over 600 ms at milestones. Pull back for growth and the badge.                        |
| Milestone             | Fire each registered mark once per visit, including the two pitched calendar taps. Effects use gain 0.3 and backing uses 0.08 through a shared master. |
| Pause or hidden tab   | Silence the master, cancel voices and suspend the context. Resume explicitly.                                                                          |
| Finale, mute or close | Resolve the opening motif over a two-second fade. Mute and close immediately stop sources, abort loading and close the context.                        |

Use the existing private launcher to supply the production reads. The browser gallery substitutes synthetic responses.

```tsx
<YearlyWrappedPlayer
   year={2026}
   load={(year) => getMyWrapped(year, owner)}
   refresh={(year) => refreshMyWrappedForExport(year, owner)}
   checkSession={checkSession}
/>
```

`checkSession` must return an unexpired timestamp only for the original owner. Save PNG pauses on the complete frame. The hook captures the current edition, revision, scene, visit, filtered position and layout. It refreshes owner-only data and checks the session before drawing and again after encoding. A redaction updates the displayed card. If a change arrives during encoding, the encoded file is discarded and Retry uses the revised frame. An unavailable edition, changed sequence or lost session removes the story. Navigating, closing, hiding or switching layouts cancels a pending save.

`download-scene.ts` copies only the visible SVG, removes measurement probes and descriptions, resolves theme colors and embeds local Outfit faces. Only inline PNG data is allowed for portraits. External images and HTML are rejected. A wide card produces 1920×1080 and a narrow card produces 1080×1350. A failed rasterization gets one half-size attempt. The browser downloads a local Blob such as `holdmetoit-2026-08-comeback.png`. Object URLs are revoked. There is no upload, share endpoint, download history, migration or role override. Play resumes from the paused position. Local copies already saved remain with the member after revocation.

### Transient playback content

After authorization, the progress bar and scene count give way to a sealed envelope. Opening it reveals the letter without adding a numbered scene. The closing keeps the finale's dimensions and `SceneBackdrop`. The letter scrolls inside the frame, with the illustration above the text in portrait and beside it in landscape. Snow falls behind the letter and stays still with reduced motion. Only the regular scene SVG can be downloaded.

Only Home and Profile opt in for 2026. The standalone route and gallery have no production reader. The player calls a separate Server Action after the regular finale has been visible for 8.5 seconds. The launcher account can only veto a stale tab. The action requires a live Auth.js session, the existing flag, exact server-side Discord identity and a readable published snapshot at real server time. A denial, missing configuration or failed request leaves the regular finale in place. No new database fields or snapshot changes are needed.

Switching tabs pauses the 8.5-second delay. Once the delay has elapsed, returning to the tab requests fresh content immediately after the player verifies access. A sealed envelope stays sealed. An opened letter resumes at its previous scroll offset. Only timing, open state and scroll position survive the check in memory. Back resets the envelope and Replay starts a new visit.

The release operator owns the two server-only settings. Use a canonical decimal Discord ID and multiline plain text with a nonempty first line and a separate last nonblank line. Literal backslash-n and real line breaks are supported. Never include values in fixtures, logs, screenshots or client configuration.

Keep this content outside scene composition, events, downloads and persistence. The client rechecks the launcher account before display and every 15 seconds while visible. Session shielding discards the text. Renewal must complete within 20 seconds of the prior check or before expiry, whichever comes first. Keep the dialog masking and Next action request and Flight response exclusions in LogRocket. Verify them with synthetic data before rollout. Back restores the finale, Next requests fresh access and Replay restarts the standard sequence.

Retire by removing the optional launcher callback, closing modules and player branch, then the extra session callback field and associated tests. The operator can disable access by withdrawing configuration. Existing archives need no migration.

### Browser verification with synthetic facts

Run from the repository root. The gallery uses the existing Vite and Playwright tooling. It bundles only in memory and intercepts all browser requests, including the synthetic session and fixtures. It requires no server, database, publication or flag change.

```powershell
npm run test -w @holdmetoit/web -- features/yearly-wrapped features/wrapped
Push-Location apps/web
# Omit this variable when Playwright Chromium is installed.
$env:WRAPPED_BROWSER_CHANNEL = "msedge"
npx tsx scripts/test-yearly-player.ts
npx playwright test -c playwright.wrapped.config.ts
Pop-Location
```

Set `WRAPPED_SCREENSHOTS` to a private output directory to save the fixture gallery. The full variant adds a nonzero punishment count to verify scene omission, tasks and long event titles in the harness. Sparse, anonymous, unavailable and empty cases are exercised by browser or component tests. A preceding production build supplies the local Outfit font. The browser test checks nonblank canvas readback for the calendar, recovery and badge. The standalone Playwright config compares real downloads to the rendered SVG at desktop and 360px widths, exercises save failures and privacy changes, and checks audio lifecycle and silent fallback. At both widths it also blocks the owner portrait request and compares the opening, teammates, buddies and finale PNGs with anonymous peers and no embedded photos. It skips the release server and database setup.

## Home and Profile

Home calls `myWrappedPromotionEntry()` alongside cockpit data, which returns `{ year, locked, unlocksAt }` or null; failed eligibility reads return null. Before disclosure the same **Your {year} in study** card is the countdown-only state: when the owner has a published edition but the effective disclosure instant (the Platform Settings `wrappedDisclosureAt` override, otherwise the edition `releaseAt`) is still future, `locked` is true and the card shows a live `Unlocks in Nd HH:MM:SS` timer instead of the Play launcher, with dismissal hidden. The client diffs local time against `unlocksAt`, ticks each second, and calls `router.refresh()` at zero and on tab resume; the server authoritatively swaps to Play only once the read gate opens, so a wrong device clock cannot start playback. The archive, player, downloads and locked-dismiss stay unavailable, and disabling `yearly_wrapped_v1` hides the teaser too. Once released the card behaves as before (`myWrappedPromotionYear()` still returns the released year for the lifecycle contract): dismissal hides it immediately and restores it with a retry on a failed write, no challenge popup state or local storage is involved, and the server checks published status, version, snapshot ownership, the half-open release interval and per-year dismissal.

The canonical profile page checks ownership before evaluating the flag. `/profile?tab=wrapped` preserves the tab on username and ID redirects. History entries follow the query string. Non-owners land on Overview. The archive requests metadata only when mounted, formats UTC dates and keeps each year’s trigger mounted through replay. Opening a dialog starts the audio gesture and loads the story module. Closing discards the story and restores focus. Session changes invalidate entry points and the player rechecks access before display and export.

### Release rehearsal

Use a fresh disposable database name containing `e2e` in `E2E_DATABASE_URL` and run `npm run test:e2e:web`. Existing disposable targets are reset by the suite. Set `PLAYWRIGHT_CHANNEL=msedge` to use installed Edge. The development test server fixes edition time at 2027-12-24 00:00 UTC while session expiry uses the real clock. The browser fixture uses one synthetic owner with one snapshot in each of two v1 years and a second member with none. The PostgreSQL suite separately generates three synthetic member snapshots and checks 2026 launch, expiration, correction, and later-year replay.

Before release, compare the restricted frozen-source counts and totals with independent verification. Deploy dormant, validate publication separately, then target authorized reviewers after launch. Check eligible and ineligible accounts before widening access. On failure, disable `yearly_wrapped_v1`, confirm fresh reads and exports fail and retain the stored snapshots. Recheck Profile after the Home window ends. Record counts and errors only.

**2026-12-14 rehearsal.** Local PostgreSQL 16 and Edge passed the synthetic release journey, including dismissal across two browser sessions, Profile history and cross-account denial. With the flag disabled, the open archive could no longer start a replay, the tab disappeared on refresh and both snapshots remained. The independent PostgreSQL lifecycle suite verified the exact 2026 boundaries and a failed correction transaction. The four-size gallery and PNG tests passed. The existing six challenge journeys are mocked. No production operations were performed.

## Local database checks

Use a disposable, empty loopback PostgreSQL database named `wrapped_phase2_test`. Install the preceding Prisma schema, then apply the actual Phase 2 SQL migration including its partial index and checks. For a schema baseline from the preceding checkout, use `prisma migrate diff --from-empty --to-schema <previous-schema.prisma> --script --output <baseline.sql>`. Apply the two SQL files in order with `psql -X -1 -v ON_ERROR_STOP=1 -f <file>`. Set `WRAPPED_TEST_URL` to the local URL without query parameters. Run `npm run test -w @holdmetoit/web -- features/yearly-wrapped --testTimeout=30000` from the root. The optional PostgreSQL suite requires an empty database, exercises a forced rollback and removes its synthetic rows. Without the URL it is skipped.

## Lifecycle

Deploy dormant. Publication, targeted preview and global rollout are separate operations. The flag never bypasses release time. Disable it to stop new reads and dismissals while retaining editions. Keep versioned renderers for historical replay. Remove restore access and retire temporary restores under the backup policy after approved preservation. Never extend this edition to later data.

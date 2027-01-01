# Changelog

Notable changes to HoldMeToIt, newest first — grouped by date, no version numbers.

Entries tagged `[user]` are user-facing and shown to everyone. Untagged entries are
internal (engineering, tooling, and infrastructure) and are shown to admins only.

## 2027-01-01

### Challenge announcements foundation: templates, scheduling, reminder and Discord pickers [internal]

Built the challenge announcements foundation across database, `@holdmetoit/discord`, web, ypt-bot and Tasker: `AnnouncementTemplate`/`AnnouncementSchedule`/`AnnouncementOutbox` schema and migrations (`20261209000000_challenge_announcements`, `20261229000000_announcement_vars_and_reminder`), format-specific default templates and placeholder engine with message splitting and allowed mentions, ypt-bot lifecycle scheduling and missing-enrollment reminder, Tasker resumable multi-part outbox delivery, team Discord role IDs, platform settings, and Discord-populated role/channel comboboxes with `:` server-emoji autocomplete. Removed configurable URL/copy settings, hardcoded HoldMeToIt/YPT links and fixed channel IDs, and stripped removed copy/channel blocks from defaults.

## 2026-12-24

### To-do dates fit across New Year [user]

Daily and weekly to-do lists now show shorter dates like Dec 28 – Jan 3. On narrow screens, Export moves below the dates when needed.

### Wrapped tab switching [internal]

Wrapped resumes the closing sequence after an access check, preserving visible time and reading position for the current visit.

### Yearly Wrapped playback isolation [internal]

Added session revalidation and regression coverage for transient player content. The optional reveal sits outside numbered playback and respects reduced motion.

### Christmas on Home [user]

Evergreen sprigs, ornaments and Christmas lights frame the Home greeting. Snow falls across the screen, fading softly over the text. Turn on reduced motion to keep the decorations still.

## 2026-12-23

### Yearly Wrapped Home countdown [internal]

Before disclosure, the Home **Your {year} in study** card shows a live `Unlocks in …` countdown to the effective release time (the Platform Settings disclosure override or the edition release) instead of Play. It revalidates from the server at zero and on tab resume; the archive, player and downloads stay locked and the feature flag hides the teaser. No migration.

### Runtime Wrapped disclosure time setting [internal]

Admins can override when the yearly Wrapped unlocks from DevBoard → Platform Settings → **Wrapped Disclosure time**. The global instant gates Wrapped reads at runtime (a future time delays reveal; a reached or past time reveals immediately) without editing the immutable published edition row or its evidence digest. Leave it empty to keep the edition's built-in release schedule. The `yearly_wrapped_v1` flag, publication state, owner/session checks and evidence validation still apply; saves and field resets are audit-logged.

### Prisma dependency security fix [internal]

Updated Prisma's transitive mysql2 driver to 3.25.0 to address GHSA-f763-mv98-7rv9. Prisma and the PostgreSQL schema are unchanged.

## 2026-12-22

### Wrapped export checks [internal]

Browser tests now compare downloaded PNGs with the player when the owner’s portrait fails to load and teammates are anonymous.

### Yearly Wrapped release time [internal]

New 2026 editions unlock on December 24 at 00:00 UTC (05:30 IST). Regenerate any draft created with the earlier launch time before publication.

### Consistent dates on Home [user]

The Home header and Daily Todos use the same UTC date on first load, even when your device clock differs from the server. Active challenges keep their own day schedule.

## 2026-12-20

### Yearly Wrapped stays open between taps [user]

Tapping just outside Pause or Back no longer closes your story. Use the close button or Escape to exit.

### Your study rhythm and a portrait keepsake [user]

Yearly Wrapped highlights the dates you reached study milestones and the weekdays you returned most often. Your finale includes a personal message and a 9:16 image you can save with your stats and badges.

### Discord portraits and badge details in Yearly Wrapped [user]

Teammates now appear with their Discord photos when available. The Study Buddy slide shows your photo beside theirs, including in the downloaded card. Each secondary badge explains what you earned and shows the study stat behind it.

### Your teammates and study buddies in Yearly Wrapped [user]

See who landed on your team most often and how many challenges you shared. If you and a teammate logged study on at least three of the same days in shared challenges, your story also highlights who matched the most days with you.

### Participant preview after reload [internal]

The preview button stays disabled until the keyboard shortcut is ready after a page reload.

## 2026-12-19

### Your Yearly Wrapped study personality [user]

New Wrapped stories highlight your strongest study pattern and up to two other achievements. The personality card shows what earned your title and how many members share it when the group has at least three members.

### Current Discord photo in Yearly Wrapped [user]

Opening a story from Home or your archive now checks for your latest Discord picture, including default avatars. Downloaded cards keep the picture you saw during playback.

### Participant preview controls [internal]

Admins and developers can switch views using the eye beside their profile or Ctrl+Shift+U (Cmd+Shift+U on Mac). Ctrl/Cmd+P stays available for printing.

## 2026-12-16

### Friends and friends-only profile details

Behind the `friends_system_v1` flag (seeded disabled), so nothing changes for users until it is enabled; add a `[user]` entry at rollout. When enabled, you can add friends from their profile and manage requests, friends and blocks on the new **Friends** page, with a Discord DM for new and accepted requests. Study activity, career stats, Pokémon collection counts and challenge results on a profile are now visible only to you, your friends, and hosts or admins. Others see name, avatar, trophy rank and challenges completed, and shared profile links no longer preview study time or streaks.

## 2026-12-15

### Retry a challenge snapshot [user]

If a challenge fails to load in Profile → History, you can retry it without refreshing the page. Selecting it again also retries the request.

### Yearly Wrapped story and keepsake update [internal]

The gated player now uses the owner’s portrait, adds three personality tags and shows personal study time as a share of eligible community totals. The finale includes a dated best day, streak and miniature calendar. Playback and PNGs omit leave labels and the punishment scene. The soundtrack now builds through milestones and resolves on the final card. Keyboard navigation resumes after an access check.

### Yearly Wrapped review fixes [internal]

The private player checks the original account on every read and export, pauses during access checks and supports retry after interruptions. Browser navigation restores the selected challenge. Verification now checks peak weeks against daily records and omits scores when coverage is incomplete. Operator commands use the selected database without loading application credentials.

## 2026-12-14

### Your Yearly Wrapped archive [user]

When your edition is available, play it from Home or **Profile → Wrapped**. Save any card as a PNG. Dismissing the Home invitation keeps your story in your private archive.

### Yearly Wrapped sound and PNG downloads [internal]

The private preview now plays optional music and scene cues, remembers mute and saves the current card locally. Downloads recheck access and teammate visibility. The feature remains disabled by default.

### Yearly Wrapped player preview [internal]

Added a private story player with up to 15 scenes, keyboard and touch controls, reduced-motion playback and a replayable final card. The existing feature flag and release date still gate access. No edition has been released.

### Auto-Team Planning and Roster Audit Improvements [internal]

Admins can auto-create balanced Team and Duo rosters from unassigned participants; Solo challenges remain excluded. Presets combine declared daily targets and counted study pace from up to three recent finalized battles, with responsive member-by-preset comparisons for team averages, balance summaries, historical details, and configured team colors. Applying a preset now rejects stale assignments, and roster capacity checks exclude withdrawn participants and synchronize concurrent enrollment or reassignment. Balance summaries cover all teams and preserve sub-minute differences; reset progress and failures stay visible in the confirmation dialog. Bulk resets create one challenge-level audit entry with prior assignments grouped by team; individual roster changes remain separately logged.

### Yearly Wrapped verified task counts [internal]

Verified weekly tasks still count when a leave entry makes competitive scores unavailable. Withdrawn participants and events outside the eligible lock window remain excluded.

## 2026-12-13

### Private Yearly Wrapped editions [internal]

Added versioned snapshots, audited generation and publication, and owner-only replay, export refresh and promotion dismissal. Teammate names require current shared roster access. The new flag defaults to disabled. No edition has been released.

### Yearly Wrapped statistics and cutoff verification [internal]

Added an offline calculation and verification tool for the 2026 edition through December 11 UTC. It reconciles member and community time across overlapping challenges and checks settled outcomes separately. The verifier rejects re-enrollments that obscure earlier activity and withholds claims when leave, roster or target evidence is uncertain. Member playback remains unpublished.

## 2026-12-11

### Profile Overview default tab & daily study activity heatmap [user]

Opening a scholar profile (`/@username`) now defaults to the **Overview** tab instead of Challenge History, removes the redundant "Back to Challenge Leaderboard" link from Challenge History, and adds a GitHub-style 53-week **Study Activity** heatmap on Overview showing each day's study duration on hover or tap.

### Gate Pokédex profile card behind pokemon feature flag [internal]

Evaluated `FEATURE_FLAG_KEYS.pokemon` (`pokemon_system_v1`) on `/@[userHandle]` and gated the `Pokédex Collection` career card in `GlobalProfileView` behind `isPokemonEnabled` (`GH #340`).

## 2026-12-09

### Sign in to attach files to bug reports [user]

Attaching screenshots or videos to a bug report now requires signing in with Discord. Guests can still send text-only feedback.

### Feedback attachment upload hardening [internal]

Signed upload URLs are now issued only to signed-in users, verification rejects (and discards, when unreferenced) objects whose stored `Content-Type` does not match the file extension or that are older than the one-hour link window, and a `CRON_SECRET`-protected route (`/api/cron/feedback-attachments`) sweeps unreferenced uploads older than two hours, resuming from a persisted offset on each run. Bucket-level MIME and size limits and the cron schedule are deployment settings (`GH #229` / `SEC-07`).

## 2026-12-08

### Fractional weekly challenge targets [user]

Challenge enrollment now accepts decimal weekly target hours with either a comma or period and previews the equivalent `HH:MM:SS` duration, so values such as `24.5` are saved as `24:30:00` without losing the fractional hour.

### Feedback submissions from scholar profile pages [internal]

Fixed the feedback dialog rejecting profile paths such as `/@username` with "URL must be a page within the app". Invalid, foreign, or preview-origin page URLs now fall back to `/` instead of blocking feedback submission.

### Security response headers and nonce-based CSP [internal]

Added baseline HTTP security response headers (`X-Frame-Options: DENY`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`) in `apps/web/next.config.mjs`, added per-request nonce-based `Content-Security-Policy-Report-Only` generation (with optional `CSP_ENFORCE=true`) in `apps/web/proxy.ts` and `apps/web/core/security/csp.ts` allowing Supabase, Discord, Pokémon/YPT image CDNs, and LogRocket script/connect/worker origins, and wired the request nonce into the cockpit rollover inline script (`GH #232` / `SEC-10`).

### Cumulative hours & synced podium/matchup in Leaderboard Day Selector [user]

Switching days in the challenge leaderboard's **Today's LB** / Day Selector now displays **Cumulative (as of Day X / Today)** alongside daily hours in the standings table and mobile cards, and updates the Top 3 podium and head-to-head team matchup cards to reflect cumulative progress through the selected day.

### Unassigned scholars in team battles & accountability pace clarity [user]

Unassigned participants in team battles are now evaluated on their individual target hours and weekly tasks instead of failing automatically for having no team, Challenge Wrapped accurately shows their solo or unassigned group contribution share, and accountability stats now clearly display **Pace Satisfied** or **Event Concluded** instead of `00:00:00 / day` once goals are met or a challenge ends.

### Unified Challenge & Platform Feedback with 1–5 ratings [user]

Challenge Feedback now runs on the unified dynamic feedback popup with 1–5 rating questions, saved in-progress drafts, and session-based reminders (or strict completion when enabled by hosts).

### Admin Challenge Feedback editor, rating analytics & flag retirement [internal]

Unified Challenge Feedback into `PlatformFeedbackForm` (`kind = CHALLENGE`, `PlatformFeedbackQuestionType.RATING`, and challenge-scoped responses via `challengeId` + `scopeKey`), added a top-level Challenge Feedback management card with version cloning and challenge response filtering in `/admin/feedback`, preserved fail-soft dynamic Discord embeds on challenge submissions, and retired `mandatory_feedback_v1` in favor of `isStrict`.

### Clearer Challenge Feedback privacy and submission handling [user]

Challenge feedback invitations now explain that admins can identify written responses, already-submitted scoped feedback is not offered again, and a dismissal failure keeps the Wrapped prompt available to retry.

## 2026-12-07

### Challenge description templates by format [user]

Team vs Team, Duos, and Solos challenges now have their own description templates and format badges. Hosts can edit the starting text or restore the recommended template.

### Weekly target cap on challenge leaderboards [user]

Completed challenge targets now cap counted study hours on Overall Rank, View by Team, and team totals (`max / max` instead of `max+x / max`) when enabled in Platform Settings, while preserving your raw daily study logs and showing your daily-capped challenge hours inside Challenge Wrapped.

### Clearer punishment verdicts in Challenge Wrapped & Summary [user]

Punished verdicts now highlight cleared target hours in green when you met your hours goal and display explicit reason badges (`Missed target hours`, `Incomplete weekly tasks`, `Team finished behind`) on both the Wrapped verdict slide and the Summary tab.

### Platform Settings toggle & lock snapshots for weekly target cap [internal]

Added `capChallengeHoursAtTarget` (default enabled) to `YptCronSettings` and the DevBoard Platform Settings console with scoreboard cache invalidation, immutable `Challenge.lockedCapChallengeHoursAtTarget` snapshots on host and bot challenge locks, and legacy locked challenge backfill/re-settlement.

### Restored mandatory challenge feedback feature flag [internal]

Re-introduced `mandatory_feedback_v1` in the feature flag registry, seed, and migrations to toggle whether post-challenge Wrapped feedback enforces submission before closing.

### Unread changelog indicator [user]

Added a subtle unread indicator on the Changelog navigation link when new product updates are published. Your seen revision is stored locally and clears automatically once you visit `/changelog`.

## 2026-12-06

### Remember last task category & copy individual tasks [user]

The cockpit now remembers your last selected task category locally across sessions. Each task context menu also includes a **Copy Task** action, with read-only context menus available on locked weekly goals.

### Stabilized feature flags retired [internal]

Decommissioned stabilized feature flags (`challenge_withdrawal_v1`, `challenge_wrapped_v1`, `platform_username`, `mandatory_feedback_v1`) and pruned unused repository scripts.

## 2026-12-05

### Multi-task paste in Add Todo modal [user]

Paste multiple newline-separated tasks into the Add Todo modal with split-field title/description parsing, shared category and status assignment, and fault-tolerant batch sync.

## 2026-12-04

### Platform feedback surveys & polls [user]

Added participant feedback popups supporting text questions and single-choice polls, with local draft autosave and session dismissal.

### Locked previous-challenge weekly goals fix [user]

Results-locked weekly goals from previous challenges now render reliably in the study cockpit.

### Platform Settings & Feedback management consoles [internal]

Added database-backed `YptCronSettings` with a DevBoard Platform Settings tab and audit drawer for runtime cron/cap/economy controls, alongside the admin Platform Feedback editor and aggregate poll results console.

## 2026-12-02

### Daily counted study cap raised to 14 hours [user]

Raised the daily counted study cap for challenge leaderboards from 12 hours to 14 hours.

### Unified challenge-participant & study-log CLI [internal]

Added a consolidated operator CLI script for managing challenge participants and study logs.

## 2026-11-10

### Streamlined Wrapped survey & join reason [user]

Streamlined the post-challenge Wrapped survey flow with a single-word join reason.

## 2026-11-09

### 1-click Discord Markdown task export [user]

Export your daily and weekly task boards directly to formatted Discord Markdown from the cockpit.

### Immediate challenge lockdown at end time [user]

Removed the 6-hour post-challenge grace period so challenges lock immediately when their timer ends.

### Auth role revalidation & security hardening [internal]

Added Discord role revalidation, shortened session lifetimes, restricted admin role editing, and resolved security advisories.

## 2026-11-07

### Canonical /@username profiles & Discord embeds [user]

Launched canonical `/@<username>` profile URLs with unified challenge participant navigation and rich Discord Open Graph embeds.

## 2026-11-06

### Platform usernames & unified profile settings [user]

Added custom platform usernames with live availability checks and a 7-day change cooldown, and consolidated audio and mascot preferences into `/profile?tab=settings`.

### Day-by-day leaderboard filtering [user]

Challenge leaderboards now include a day filter so you can inspect standings and stats for any individual challenge day.

### Next.js 16, React 19 & Prisma 7 upgrade [internal]

Upgraded the web app and database stack to Next.js 16, React 19, and Prisma 7 with the `pg` driver adapter, configurable TLS/CA validation, and feedback URL/mention sanitization.

## 2026-11-03

### Customizable Wrapped doodle mascots [user]

Added Doodle Cat, Doodle Dog, and Doodle Bunny companion mascots alongside Googly Eyes, complete with a selector in Profile Settings.

### 24-hour edit lock on challenge-linked weekly goals [user]

Challenge-linked weekly goals now lock 24 hours after creation to protect accountability commitments while keeping completion toggles open.

### Changelog audience filtering & sanitized client errors [internal]

Added admin audience filter controls on `/changelog`, hardened markdown path resolution, and standardized correlation-ID error sanitization across web actions and the Tasker bot.

## 2026-11-02

### Preferences hub & completion sound effect [user]

Added a dedicated preferences page accessible via the header. Customize themes, manage notifications, and toggle an opt-in "yippee" sound effect that plays when completing tasks.

### Leaderboard progress & pace status indicators [user]

Desktop standings now feature Progress % and real-time Pace Status badges (On Track, At Risk, Completed, Punished). Team view also displays unassigned participants in a dedicated section.

### Weekly goals checklist on participant profiles [user]

Participant profile pages now display a paginated checklist of challenge-linked weekly goals.

### Study log limits & hours preservation [user]

Raised the raw daily log cap to 20 hours for comprehensive logging, with a 12-hour scored cap for leaderboard rankings. When withdrawing mid-challenge, your historical study hours are now safely frozen and preserved.

### Leaderboard quick-pardon & compact host actions [internal]

Hosts can now trigger the pardon modal directly from post-lock leaderboard rows with compact icon actions.

### Weekly task anchoring & auto-lock reconciliation [internal]

Weekly tasks are anchored to their creation week to prevent sticking across new weeks, and three-condition accountability checks now auto-reconcile on 6-hour grace auto-locks.

## 2026-11-01

### Guest cockpit dashboard [user]

Unauthenticated visitors can now explore a fully interactive guest cockpit landing page before logging in with Discord.

### Sick mode status badge [user]

Added a Sick Mode toggle to profiles with a temporary status badge and an automatic 3-day reminder prompt.

### Confetti on task completion [user]

Checking off any daily or weekly task now triggers an obsidian-themed celebratory confetti burst.

### Anchored Head-to-Head banner & dynamic leader badge [user]

Matchup banner cards remain anchored at the top of the leaderboard with a dynamic badge highlighting the leading team.

### Global user profiles [user]

New public `/profile/[id]` pages featuring career study statistics, challenge participation snapshots, and direct links from leaderboards.

### Admin user directory console [internal]

Added a searchable `/admin/users` management console with an inspector side-sheet for viewing account details, assigning roles, and reviewing user audit trails.

### Multi-tab offline queue concurrency hardening [internal]

Secured task sync with Web Locks leader election across browser tabs, scoped mutations by user ID, and routed persistent failures to a dead-letter queue with manual retry options.

## 2026-10-31

### Homescreen welcome link to global profile [user]

The cockpit welcome message now links directly to your global profile and career stats.

### Optimistic concurrency & single write path for tasks [internal]

Consolidated task edits, moves, and rollovers through the offline sync queue. Added per-row revision counters on tasks and categories to prevent lost updates during concurrent edits.

### Field-scoped edits & category uniqueness [internal]

Task edits now send field patches instead of full rows, and active category names enforce case-insensitive uniqueness per user. Upgraded Zod to 4.6.6.

## 2026-10-30

### Serialized challenge results lock & input freeze [internal]

Enforced row locks on challenge finalization, froze study logs and goal linkages at lock time, and added a unique database constraint guaranteeing one punishment record per participant.

### Shared Discord interaction package [internal]

Extracted shared Discord interaction handling into the `@holdmetoit/discord` package for unified web and Tasker bot communications.

## 2026-10-29

### Task status transition & hydration stability [internal]

Eliminated task status flicker and sync flashes during rapid status toggles.

## 2026-10-28

### Calendar week navigation & compact date picker [user]

Added calendar week navigation and a compact popover date picker to the task board, making it easy to jump across challenge days.

### Category collapse state persistence [user]

Task category collapsed/expanded states now persist across page refreshes and tab switches without layout shift.

### Daily rollover snooze & mobile view switcher [user]

Added a daily reminder snooze for unfinished tasks from yesterday, alongside a Daily/Weekly view switcher and quick-add actions on mobile.

### YPT bot HEAD /health probe & date range fixes [internal]

Added HEAD `/health` liveness checks to the YPT bot and fixed date boundary calculations for non-7-day challenges.

## 2026-10-27

### Optional punishment profile pictures [user]

Hosts are no longer required to provide a punishment image when creating challenges; unpunished forfeits safely omit download prompts.

## 2026-10-26

### Duo team self-renaming [user]

Participants in duo challenges can now customize and rename their own team identity directly from the challenge page.

### Incomplete task rollover & challenge goal scoping [user]

One-click rollover for yesterday's uncompleted tasks and context-menu actions to scope tasks as official Challenge Goals.

### YPT cron execution audit logging [internal]

Background YPT sync runs now record structured execution logs in the `CronLog` database table for admin inspection.

## 2026-10-25

### Personal task checklist without active challenges [user]

The daily task checklist and week navigation are now fully accessible for personal productivity even when not enrolled in a challenge.

## 2026-10-24

### On-demand Discord avatar sync & image cropping [user]

Sync your latest Discord profile picture on demand from your profile page. Challenge creation now includes pre-upload cropping (5:1 banner, 1:1 avatar) with resolution checks.

### 14-hour daily study evaluation cap [user]

Introduced daily hours evaluation caps with visible raw vs counted hours in daily history to encourage healthy study pacing.

### Serverless auth hardening & YPT bot modular refactor [internal]

Replaced in-memory rate limiting with stateless session validation, persisted OAuth tokens for silent re-auth, and refactored the YPT bot into a modular architecture.

## 2026-10-23

### Expandable task descriptions & tooltips [user]

Long task descriptions can now be expanded in-place with hover tooltips for previewing truncated content.

### Automated database backup script [internal]

Added scheduled database backup routines with retention policies to the automation bot.

## 2026-10-22

### Challenge self-withdrawal & undo enrollment [user]

Participants can now self-withdraw from challenges with an immediate undo action in the enrollment interface.

### Multi-issue feedback sync & economy feature gating [internal]

User feedback submissions now synchronize automatically across GitHub and Jira. Economy and wallet features were isolated behind rollout feature flags.

## 2026-10-21

### LogRocket session recording feature flag [internal]

Client session recording gated behind a feature flag for instant disabling without deployments.

## 2026-10-20

### Open Graph previews for Discord embeds [user]

Challenge and profile links now generate rich Open Graph embeds when shared on Discord and social platforms.

---

## 2026-10-19

### Leaderboard ordering, hero cleanup, and join CTA state [user]

The trophy leaderboard now always starts at rank #1 on page 1, regardless of how the
underlying rows arrive. Removed the internal "Clash of Clans Style League" header pill,
and the "Join Active Battles" button is now hidden while you are already enrolled in an
ongoing challenge.

## 2026-10-15

### Participant preview hides all admin controls

Fixed "Preview as Participant" so admins/devs no longer see admin-side surfaces while previewing: the
participant-stats host override, the home-page DevBoard link, and the DevBoard nav link now respect the
preview state, and `/admin` + `/devboard` redirect to `/` while preview is active.

### Challenge Wrapped kill switch

Placed the Challenge Wrapped experience behind the `challenge_wrapped_v1` feature flag: the dashboard
story popup + Shy Card, the post-lock **Summary** tab, the challenge story popup and feedback dialog, and
the wrapped Server Actions all resolve the flag server-side and fail closed, so the feature can be
dark-launched or killed from `/devboard` without a deploy.

## 2026-10-12

### Challenge Summary design token harmonization [user]

Harmonized the post-lock Challenge Summary tab (`?tab=summary`) with the Obsidian design system, replacing all prototype colors with ratified tokens, dynamic team palettes, house verdict badges, and second-level mono tabular clock displays.

### Migrated Challenge Wrapped modal to Tailwind CSS v4

Migrated the challenge wrapped story modal to pure Tailwind CSS v4 utilities and removed the standalone CSS module (`challenge-wrapped-modal.module.css`), maintaining a 100% Tailwind CSS architecture.

## 2026-10-11

### Lock results after natural expiry [user]

Hosts can lock and finalize a challenge — and evaluate dual-failure punishments —
even after its timer has naturally ended, instead of only before expiry. Results
lock once and stay locked.

### Challenge lock schema

Added `resultsLockedAt` to `Challenge` with an idempotent migration, so
finalization is persisted and repeat-safe.

### Structured event logging & failure diagnostics

Unified, severity-filtered logger wired across all server actions, route handlers,
auth events, and error boundaries — one-line JSON on the server and LogRocket
forwarding on the client.

### Migrated to Vitest 5 + Tailwind CSS 4

Consolidated five dependabot updates, upgraded the test runner (Vitest 3 → 5) and
the styling engine (Tailwind 3 → 4), and raised the Node floor to 22.12.

## 2026-10-10

### Public changelog page [user]

A date-grouped changelog at `/changelog`, rendering this very file. User-facing
entries are public; internal entries are visible to admins.

### Participant weekly target hours override [user]

Mods and devs can adjust any participant's weekly target commitment with an
audit-logged reason, from the Manage tab, the Leaderboard, and participant profiles.

### Remove participants from a roster [user]

Hosts can remove a participant (UPCOMING/ACTIVE only) with a required reason,
purging their logs, punishment, leaderboard, and team-member rows.

### Forfeit picture moved into Overview [user]

Merged the old About tab into Overview and added a Forfeit Avatar card with a
direct "Download Forfeit PFP" button.

### Reset overall time to zero [user]

Admins can reset a participant's accumulated hours to 0, and zero-hour submissions
are no longer blocked.

### Yeolpumta (YPT) integration groundwork [user]

Initial client-side groundwork for importing/aligning with YPT.

### DB migration, error surfacing & CI gates

Added the `isLeave` migration to both study-log tables, re-landed PR #67 after a
schema-drift regression, surfaced cockpit and participant-stats data errors instead
of swallowing them, and added CI that blocks schema changes without a migration.

## 2026-10-09

### Participant statistics profiles [user]

Challenge-specific, read-only participant pages showing declared targets, total
logged time, daily history, rank within team, and leaderboard standing.
(`/challenge/[id]/participant/[participantId]`)

### Search, filtering & "view by team" [user]

Search, filtering, and a view-by-team mode across all data lists, plus pagination
on the leaderboard, participant lists, audit logs, roster, and admin views.

### Dynamic team colors [user]

Teams and their leaderboard entries now derive from a dynamic color palette with
WCAG AA contrast.

### Public challenges directory [user]

New public `/challenges` catalog with role-gated admin controls.

### Audit study-hour submissions [user]

Study-hour submissions are now recorded in the event audit log.

### Move tasks from past days [user]

Daily todos can be moved from past days to today or a future day, with past-day
move guards.

### Header navigation [user]

Replaced the "Admin Console" header button with a "Challenges" link.

### Future-hours guard [user]

Moderators can no longer add or edit hours for future dates.

## 2026-10-08

### Weekly categories as daily parents [user]

Weekly categories can be inherited as parent categories for daily tasks, with an
independent-category option.

### Participant preview mode [user]

A global header toggle lets admins and devs preview every page exactly as a regular
participant sees it.

### Clear-time admin action [user]

Replaced hour presets with a single "clear time" button and removed internal law
labels from the UI.

### Reliability & tooling

Added client-side caching with dynamic stale times, fixed task `dueDate`
preservation across sync and refreshes, integrated the immutable event audit log,
and added a Prettier/ESLint pre-commit hook.

## 2026-10-07

### Week-wide daily tasks [user]

Daily todos across the whole week with an interactive day switcher, plus task
permissions (today/yesterday for regular users; hour editing for mods and devs).

## 2026-10-06

### Offline-first tasks [user]

Tasks persist to IndexedDB (`holdmetoit_db`) and sync to the cloud in the
background, with drag-and-drop reordering of categories and tasks across the daily
and weekly boards.

### Event audit trail & UTC timetables [user]

Immutable event audit trail and strict UTC-normalized challenge timetables.

### Todo status overhaul [user]

Reworked todo states into in-progress, crossed-out, and clean to-do views.

### Challenge-day logging [user]

Log any challenge day via a date selector, with a future guard and UTC formatting.

### Feedback reporting [user]

In-app bug/suggestion reporting with `FB-XX` codes and Discord embed delivery.

### Sync & polish

Feedback observability via LogRocket, and Supabase image remote-pattern fixes.

## 2026-10-05

### Mobile responsiveness & card leaderboard [user]

Optimized layouts for 360px viewports and added a card-based leaderboard view.

### Developer (DEV) role [user]

Introduced the `DEV` role and streamlined Discord RBAC gating.

### Task & category context menus [user]

Added task/category context menus and segregated daily and weekly categories.

### Logging UX [user]

Pre-fill committed hours, support log updates, and conditionally gate the yesterday
toggle.

### Cockpit & admin polish [user]

Empty challenge states in the banner, constrained modal hour/leave inputs, and
aligned admin action buttons with the design.

## 2026-10-04

### Dynamic lifecycle & banners [user]

Dynamic timestamp-based lifecycle status and countdown, plus dynamic dashboard
banner variants and a redesigned challenge hero banner.

### Matchup share & team targets [user]

Dynamic matchup share percentages and team target progress on the leaderboard.

### Categorizable daily & weekly todos [user]

Introduced the categorizable daily/weekly todos architecture.

### Roster & enrollment redesign [user]

Made participant team optional and redesigned the enrollment modal.

### Event header & punishment PFP uploads [user]

Independent event header and punishment PFP uploads via Supabase Storage.

### Obsidian theme & Manage tab [user]

Obsidian theme overhaul, consolidated home cockpit, and the challenge Manage tab.

### Cockpit decomposition & session caching

Split the monolithic home cockpit into modular components, relocated challenge
views and pruned declarations, and deduplicated session reads with React `cache`
plus parallelized page queries.

## 2026-10-03

### Manual weekly hours board [user]

A host-entered weekly hours board for slot-by-slot totals, independent of the
daily-log scoreboard.

## 2026-09-08

### Discord role-based auth [user]

Authorization based on Discord roles.

## 2026-09-07

### Discord auth UI [user]

Integrated the Discord auth header and controls across layouts, with OAuth actions
and the `UserNav` component.

### Self-enrollment & rosters [user]

Participant self-enrollment, admin roster assignment, and avatar domain support.

### Challenge operations [user]

Challenge creator, kickoff/lock triggers, hours override, and the Discord
broadcaster.

### Scoreboard & punishment wall [user]

Live match scoreboard, standings table, and the punishment wall.

### Deployment & QA groundwork

Direct URL for Supabase connection pooling, and the E2E Quality Matrix test suite
certifying the Phase 0 release gate.

## 2026-09-06

### Participant cockpit & daily logging [user]

The first participant cockpit with daily study logging.

### Persistence & Discord auth [user]

Database persistence and the initial Discord authentication flow.

### Interactive study prototype [user]

An interactive, cozy study prototype with bespoke assets.

### Scaffolding

Production app scaffold, pure domain engine, cinnamon design tokens, CODEOWNERS,
and the core documentation suite.

## 2026-09-05

### Initial commit

Repository created.

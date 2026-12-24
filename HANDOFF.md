# HANDOFF.md — Engineering Operational Relay & Milestone Tracker

> **Project:** HoldMeToIt (Gamified Study Accountability & Challenge Management Platform)  
> **Repository:** `github.com/lrfs-devs/holdmetoit`\
> **Integration/Deploy Branch:** `dev` · **Krish's working branch:** `krish` (Codex and Antigravity)\
> **Document Status:** Active Operational Relay (Living Document)  
> **Last Updated:** 2026-12-24 (Wrapped playback isolation)\
> **Governance:** Subject to strict **Handoff Pruning & Obsolescence Rule (§9.3 in `AGENTS.md`)**

---

## 1. Current State at a Glance

Yearly Wrapped Phases 1–5 match the production branch ([PR #343](https://github.com/lrfs-devs/holdmetoit/pull/343)). The owner and teammate portraits, social highlights, badge explanations, weekday chart, milestones, personal closing and portrait download are included. Verify the live OAuth path before release. Physical listening remains unverified. Entry points are owner-only and disabled by default. Challenge Wrapped retains its existing lifecycle.

| Milestone                           | Status                                                                                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Wrapped playback isolation          | Shared finale frame and seasonal artwork reviewed locally at 360px and 1366px. Session masking review pending.                            |
| Home date hydration                 | Verified consistent UTC dates on signed-in and guest Home with different server and browser clocks.                                       |
| Christmas Eve rollout               | Teammate owns deployment, flags and planned countdown. Revision 1 published. Keep the flag disabled.                                      |
| Yearly Wrapped 2026, Phase 1 (#101) | UTC data rules and offline report implemented. Available records through December 11 UTC preserved and reconciled on an isolated restore. |
| Yearly Wrapped 2026, Phase 2 (#101) | Private editions, audited writes, owner reads, export refresh and dismissal verified on synthetic records. The flag defaults to disabled. |
| Yearly Wrapped 2026, Phase 3 (#101) | Private player and synthetic browser gallery implemented. Backdrop clicks preserve playback on desktop and mobile layouts.                |
| Yearly Wrapped 2026, Phase 4 (#101) | Gesture-controlled music, cues and local PNG downloads added to the private player.                                                       |
| Yearly Wrapped R4                   | CI green, 3,584 web tests and 38 browser tests passed. Peer approval and live checks pending.                                             |
| Yearly Wrapped R3                   | Edge passed both integrated journeys and all ten export and playback tests. Live Discord and device checks remain open.                   |
| Yearly Wrapped R2                   | Disposable 2026 edition validated against the frozen export. Production revision 1 verified and published.                                |
| Yearly Wrapped R1                   | Complete locally at 9b6874a with dev 17a3bac.                                                                                             |
| Yearly Wrapped, Phase 5             | Home promotion and Profile archive implemented behind the disabled flag. Production snapshots are ready.                                  |
| Yearly Wrapped ranked badges        | 14 primary titles verified. New drafts freeze the ranked results. Existing archives remain readable.                                      |
| Yearly Wrapped social highlights    | Saved rosters and shared logging dates verified offline. New draft required. No change to competitive outcomes.                           |
| Yearly Wrapped personal highlights  | Implemented in the existing scenes. No changes to frozen facts, scoring or playback duration.                                             |
| Yearly Wrapped pre-merge review     | Home and archives refresh the Discord portrait on open. Live OAuth verification and physical listening pending.                           |

Earlier platform milestones follow. See the current session below for verification results.

| Milestone                                                    | Earlier status                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 0 feature parity (vs `FEATURES.md`)                    | ✅ **100%** — Solo auto-punishment math, uncapped solo capacity, ⚡ Solo Scholar branding, Host Pardon modal (`FEAT-PUN-04`), Punishment Wall (`FEAT-PUN-02`), Solo lifecycle E2E suite; canonical route redirects + edge guard landed from `dev`                                                                                                                      |
| Phase 0 Milestone Gate 1 (`ROADMAP.md` §3.4)                 | ❌ Not passed: no live pilot challenge has run; Vercel deployment not recorded in the repo                                                                                                                                                                                                                                                                             |
| Phase 1 (Economy Foundation)                                 | ✅ 100% Shipped & Verified: Wallets, immutable append-only ledger, study rewards (100 coins/hr with fractional carry), available vs. reserved balance tracking                                                                                                                                                                                                         |
| Phase 2 (YPT, Challenge Economy, & Betting)                  | ✅ 100% Shipped & Verified: YPT webhook ingest & account linking, incremental study rewards, challenge reward settlement on lock, virtual-coin betting on Solo/Duo/Team challenges with atomic stake reservation and idempotent settlement                                                                                                                             |
| Phase 2A (Pokémon Catalogue Data — DB-resident)              | ✅ Catalogue lives entirely in the DB (1,025 species + 326 forms). The one-off bundle importer, its CLI, and seeders were removed; the `metadata` JSON was normalized into `PokemonForm` / `PokemonAbility` tables + scalar columns via `20261022000000_normalize_pokemon_catalogue`. The DB is the source of truth; empty environments restore from DB snapshot/dump. |
| Phase 3 (Pokémon Catalogue, Collection & Progression Found.) | ✅ 100% Shipped & Verified: Normalized schema (`PokemonSpecies`, `UserPokemon`), 6-tier rarity hierarchy, pure domain progress engine, Pokédex catalogue & collection views at `/pokemon`, detail modal, idempotent seeding script, spectator support                                                                                                                  |
| Phase 4 (Pokémon Acquisition, Gacha & Economy Integrity)     | ✅ 100% Shipped & Verified: Elimination of arbitrary manual adjustments, authoritative deduplicated study hours (capped at 50.4ks/day), 500h/1000h hidden lifetime progression gates, CSPRNG acquisition engine, pity lock preservation, atomic transactions                                                                                                           |
| Phase 5 (Verified YPT Identity & Trophy Ranking System)      | ✅ 100% Shipped & Verified: Searchable member selector dropdown, strict admin approval gate, 1:1 verified YPT identity protection, immutable TrophyTransaction ledger, Clash of Clans–style ranking (Recruit -> Champion), 3-layer progression profile                                                                                                                 |
| Phase 6 (ypt-js Integration & Automated Study Sync)          | ✅ 100% Shipped & Verified (Session 137 rework): a shared YPT **service account** (`YPT_EMAIL`/`YPT_PASSWORD`/`YPT_GROUP_IDS`) reads the group roster; users pick their own account from the list (no email/password), DEV-only approval, and **no per-user tokens**. Live study-hour sync (1 coin / 36s, fractional carry) now runs through the service account.      |

### 1.1 Live Routes

The preview route `/wrapped/2026` requires the current owner session and `yearly_wrapped_v1`. The action enforces release time. See the [synthetic browser instructions](docs/yearly-wrapped/README.md#browser-verification-with-synthetic-facts).

| Route                                         | Purpose                                                                                                                                                                            | Access                                                   |
| :-------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------- |
| `/`                                           | Home cockpit: Guest Cockpit (unauthenticated) · Authenticated cockpit (banner variants, progress/deficit card, Log Hours modal, Daily/Weekly task board; wrapped popup + Shy Card) | Guest (rich guest landing & local sandbox) / Participant |
| `/challenges`                                 | Dedicated public challenges directory (Events card grid, role-gated Create Challenge button)                                                                                       | Public spectator / Participant / Admin                   |
| `/changelog`                                  | Public date-grouped product changelog (unlinked; reachable by URL only)                                                                                                            | Public spectator                                         |
| `/challenge/[id]`                             | Tabs: Overview (includes Timetable & Forfeit Avatar) · Leaderboard · Summary (post-lock) · Manage (admin only) · Event Audit                                                       | Public spectator                                         |
| `/challenge/[id]/participant/[participantId]` | Challenge-specific participant statistics, targets, daily history & read-only profile                                                                                              | Public spectator / Participant / Admin                   |
| `/admin`                                      | Host management console for audited trophy adjustments and challenge operations (YPT verification is DEV-only in the DevBoard)                                                     | `ADMIN` / `DEV`                                          |
| `/admin/users`                                | Global user directory and participant roster with role assignment, cross-challenge tracking, and audit trail                                                                       | `ADMIN` / `DEV`                                          |
| `/admin/challenges/new`                       | Challenge creator wizard (event header required, punishment PFP optional)                                                                                                          | `ADMIN` / `DEV`                                          |
| `/friends`                                    | Friend requests, friends and blocks                                                                                                                                                | Authenticated                                            |
| `/profile`                                    | Global user profile & career stats view for current session user                                                                                                                   | Authenticated                                            |
| `/profile/[userId]`                           | Public global profile, career stats, and historical challenge archive snapshot                                                                                                     | Public spectator / Authenticated                         |
| `/devboard`                                   | DevBoard runtime feature flag console, instant kill switches, tester assignments                                                                                                   | `DEV` only                                               |
| `/wallet`                                     | Virtual currency wallet, ledger history, reconciliation audit & coin balances                                                                                                      | Authenticated / Participant                              |
| `/pokemon`                                    | Pokédex catalogue, personal study-backed companion collection, species detail modal, progress metrics                                                                              | Public spectator / Participant                           |
| `/pokedex`                                    | Public alias and permanent redirect to `/pokemon`                                                                                                                                  | Public spectator / Participant                           |
| `POST /api/feedback`                          | Bug/suggestion intake → DB + Discord embed                                                                                                                                         | Anyone                                                   |
| `POST /api/tasks/sync`                        | Offline task queue batch sync                                                                                                                                                      | Authenticated                                            |

> **Removed routes:** `/dashboard` (replaced by `/`), `/admin/challenges/[id]/roster` (replaced by the Manage tab), and `/challenge/[id]/manual` (deprecated and removed; superseded by challenge scoreboard + admin hours override grid). Several `revalidatePath("/dashboard")` calls remain and do nothing; they're harmless but should be cleaned up.

### 1.2 RBAC Model

- `DEV` → Discord snowflake listed in `DEV_DISCORD_IDS` (JSON array; legacy alias `DISCORD_DEV_IDS` still read).
- `ADMIN` → user holds a role in `DISCORD_ADMIN_ROLE_IDS` within `DISCORD_GUILD_ID` (looked up with `DISCORD_BOT_TOKEN`; OAuth scope stays `identify`).
- `PARTICIPANT` → everyone else. The `DISCORD_ADMIN_IDS` whitelist has been removed.
- **Revalidation (GH #227):** `ADMIN`/`DEV` sessions are re-checked against Discord at most every 5 minutes per process and **demoted** (never promoted) when Discord no longer grants the role. Sessions last 7 days (`updateAge` 1 day). The `/admin/users` role editor is revoke-only and cannot touch `DEV` users. Details: `docs/security/README.md` §5.
- **Global Participant Preview:** ADMIN and DEV can use the eye beside the profile or Ctrl/Cmd+Shift+U. Preview hides privileged controls while retaining the real session role.

---

## 2. Phase 0 (MVP Core) Feature Status Matrix — Verified Against Code

Legend: ✅ Done end-to-end · ⚠️ Partial / backend-only / deviates from spec · ❌ Missing

| Feature ID      | Feature                                |       Status        | Evidence / Gap                                                                                                                                                                                                                                                                                                                                         |
| :-------------- | :------------------------------------- | :-----------------: | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Christmas Home  | Ornaments, lights and full-screen snow | Awaiting deployment | christmas_home_v1 verified GLOBAL in the shared database. See [flag operations](docs/feature-flags/README.md).                                                                                                                                                                                                                                         |
| FEAT-AUTH-01    | Discord OAuth (`identify`)             |         ✅          | `core/auth/index.ts`; role synced on sign-in via `syncUserRoleFromDiscord`                                                                                                                                                                                                                                                                             |
| `FEAT-AUTH-02`  | Public spectator mode                  |         ✅          | `app/challenge/[id]/page.tsx` renders without a session                                                                                                                                                                                                                                                                                                |
| `FEAT-CHAL-01`  | Multi-format challenge creator         |         ✅          | `/admin/challenges/new`; banner + PFP uploads go to Supabase Storage                                                                                                                                                                                                                                                                                   |
| `FEAT-CHAL-02`  | Host manual kickoff                    |         ✅          | Manage tab → `kickoffChallengeAction` (sets `startAt = now`; status is derived from timestamps)                                                                                                                                                                                                                                                        |
| `FEAT-CHAL-05`  | Lock final results                     |         ✅          | Manage tab → `lockChallengeResultsAction`. Fix D1: `resultsLockedAt DateTime?` allows idempotent post-expiry locking. Session 83: lock now runs the three-condition evaluator (weekly tasks + hours + winning team; ties never punish) and writes `PunishmentRecord` rows only for punished members                                                    |
| `FEAT-CHAL-06`  | Duo partner self-naming                |         ❌          | No participant-side duo naming code exists. Only hosts can rename teams (Manage tab → Team Identities)                                                                                                                                                                                                                                                 |
| `FEAT-AUDIT-01` | Append-only audit trail                |         ⚠️          | `features/audit/data/audit-log.repository.ts` stores events in PostgreSQL (`audit_logs`) and in-memory fallback. Event Audit tab UI live in `/challenge/[id]`.                                                                                                                                                                                         |
| `FEAT-DECL-01`  | Declared target hours (`HH:MM:SS`)     |         ✅          | Entered in the enrollment modal (1–105h). Note: `leaveDays` is accepted by the action but **silently discarded** (no column)                                                                                                                                                                                                                           |
| `FEAT-DECL-02`  | Mandatory weekly goals checklist       |         ✅          | Challenge-linked tasks: `Task.challengeId` (nullable; SetNull FK) + soft delete (`deletedAt`, tombstoned category names). New tasks are stamped to the user's current challenge via `resolveTaskChallengeId` (ACTIVE preferred, else soonest UPCOMING); one-time backfill linked all existing tasks to the October challenge                           |
| `FEAT-DECL-03`  | Declaration lock on `ACTIVE`           |         ✅          | Targets can't be edited after enrollment at all. Late enrollment is still allowed while `ACTIVE` (only `COMPLETED` blocks it)                                                                                                                                                                                                                          |
| `FEAT-DECL-04`  | Host weekly target hours edit          |         ✅          | `AdminTargetOverrideModal`: mods/devs can adjust any participant's weekly target commitment (1h–105h) with immutable `TARGET_HOURS_OVERRIDE` audit logging; integrated across Manage tab, Leaderboard tab, and Participant Stats profile                                                                                                               |
| `FEAT-LOG-01`   | Daily `HH:MM:SS` self-logging          |         ✅          | `daily-hours-modal.tsx`: participants restricted to today/yesterday self-logging (`ONLY_TODAY_OR_YESTERDAY_ALLOWED`), non-scrolling 7-day selector, native picker (`max=today`), domain guards                                                                                                                                                         |
| `FEAT-LOG-02`   | 20h log limit · 14h counted cap        |         ✅          | `MAX_DAILY_LOG_SECONDS` (72,000s) accepts raw logs; `MAX_COUNTED_DAILY_STUDY_SECONDS` (50,400s) caps all scoring via `capDailyStudySeconds`                                                                                                                                                                                                            |
| `FEAT-LOG-04`   | Admin inline hours override UI         |         ✅          | `AdminHoursOverrideModal`: mods and devs (`ADMIN`, `DEV`) can override any participant's hours for any day of the week (D1..D7) with mandatory audit reason; integrated into Manage tab roster & Leaderboard tab                                                                                                                                       |
| `FEAT-LEAD-01`  | Head-to-head scoreboard                |         ✅          | `challenge-leaderboard-tab.tsx`: matchup card with share % and team targets                                                                                                                                                                                                                                                                            |
| `FEAT-LEAD-02`  | Unified standings table                |         ✅          | Desktop table plus mobile card layout. Standings now carry real weekly-task counts (challenge-linked, soft-deletes included) which also drive the sort tie-break — no "Goals Done" column                                                                                                                                                              |
| `FEAT-LEAD-03`  | Catch-up deficit engine                |         ✅          | `deficit.ts` + `cockpit-progress-card.tsx`                                                                                                                                                                                                                                                                                                             |
| `FEAT-PUN-01`   | Three-condition auto-flagging          |         ✅          | `evaluateLockOutcome` (pure): saved = hours met AND all challenge-linked weekly tasks complete (soft-deleted rows count) AND in a winning team; ties never punish (`resolveWinningTeamIds`). `PunishmentRecord` row presence = punished; pardons preserved                                                                                             |
| `FEAT-PUN-02`   | Punishment Wall                        |         ❌          | `punishment-wall.tsx` was deleted in `88779bd`. The Overview tab only mentions it in copy                                                                                                                                                                                                                                                              |
| `FEAT-PUN-03`   | Punishment PFP download button         |         ✅          | Overview tab contains dedicated Forfeit Avatar & Accountability card with image preview, Law L6 explanation, and direct "Download Forfeit PFP" button                                                                                                                                                                                                  |
| `FEAT-PUN-04`   | Host pardon                            |         ⚠️          | `adminPardonAction` preserved and adapted (findFirst update-or-create; `PunishmentRecord` keeps `isPardoned/pardonReason/pardonedById`); **no UI** (`admin-goals-pardons.tsx` was deleted in `364c7a1`)                                                                                                                                                |
| `FEAT-WRAP-01`  | Challenge wrapped story popup          |         ✅          | `features/wrapped/presentation/challenge-wrapped-modal.tsx`: auto-opens for enrolled participants while locked; localStorage-first flags (`hmt:wrapped:{challengeId}`); `isWrappedSeen` flips at the feedback slide; 3-day window + page-load auto-seen (`markWrappedSeenIfExpiredAction`); mandatory post-challenge feedback enforced until submitted |
| `FEAT-WRAP-02`  | Challenge wrapped summary tab          |         ✅          | `?tab=summary` (post-lock): `challenge-summary-tab.tsx` renders the challenge-level story for everyone plus the personal wrapped block (verdict, reasons, best day, vs-average, team share, daily bars, weekly tasks) for enrolled participants                                                                                                        |
| `FEAT-DISC-01`  | 1-click Discord summary copy           |         ❌          | Removed (superseded by in-app Challenge Summary tab & personal Wrapped story dialog)                                                                                                                                                                                                                                                                   |

### 2.1 Shipped Beyond the Original P0 Spec

| Capability                                            | Location                                                            | Notes                                                                                                                                                                                                                  |
| :---------------------------------------------------- | :------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Categorized Daily/Weekly to-do board with drag & drop | `features/tasks/`, `cockpit-tasks-section.tsx`                      | Offline-first IndexedDB (`holdmetoit_db`), debounced background sync, guest→user migration on login                                                                                                                    |
| Global Participant Preview Mode                       | `components/ui/header.tsx`, `preview-mode.ts`                       | ADMIN/DEV header toggle and Ctrl/Cmd+Shift+U shortcut                                                                                                                                                                  |
| Feedback & bug reporting                              | `features/feedback/`, `app/api/feedback/route.ts`                   | Floating trigger button, `FB-XX` codes, bug-report image/video attachments (Supabase `feedback-attachments/`), Discord embeds, GitHub issues (fine-grained PAT), Jira Cloud issues (API token), LogRocket session link |
| LogRocket observability                               | `core/observability/`                                               | Session replay, `error.tsx` / `global-error.tsx` boundaries                                                                                                                                                            |
| Structured diagnostics logging                        | `core/observability/logger.ts`, `core/observability/domain/`        | Unified server/client logger (pure `domain/` model + Vitest), `LOG_LEVEL` filtering, one-line JSON on the server; instrumented across all server actions, routes, auth events and error boundaries                     |
| Manual weekly slot leaderboard                        | `features/leaderboard/*manual*`, `/challenge/[id]/manual`           | ⚠️ Stores `sessionHours` as `Decimal(6,2)`, which violates **Law L8** (integer seconds)                                                                                                                                |
| Dynamic cockpit banner (7 variants) & hero banner     | `cockpit-banner.ts`, `challenge-hero-banner.tsx`                    | Matches the Figma                                                                                                                                                                                                      |
| `DEV` role                                            | `auth-roles.ts`, `discord-guild.service.ts`                         | Grants full admin plus developer access                                                                                                                                                                                |
| Admin roster participant removal                      | `challenge-manage-tab.tsx`, `challenge-admin.repository.ts`         | Host removes a participant (`UPCOMING`/`ACTIVE` only) with a mandatory audit reason; purges logs, punishment, leaderboard entry, and team-member rows                                                                  |
| Public date-based changelog                           | `CHANGELOG.md`, `features/changelog/`, `app/changelog/`             | `/changelog` renders the root `CHANGELOG.md` (parsed dep-free); `[user]` entries are public, untagged are admin-only; unlinked public route                                                                            |
| Challenge Wrapped & Three-Condition lock              | `features/wrapped/`, `features/accountability/domain/punishment.ts` | Post-lock wrapped (`?tab=summary` + auto-popup, localStorage-first flags, 3-day auto-seen); challenge-linked tasks + soft delete; `evaluateLockOutcome` saves only on tasks+hours+winning team (ties never punish)     |

---

## 3. Known Defects & Technical Debt (Prioritized)

|  #  | Severity | Issue                                                                                                                                                                                                                                                                                                                                                                 | Suggested Fix                                                                                                                                                                            |
| :-: | :------: | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  |    ✅    | **RESOLVED (2026-10-11):** Lock Results fails after natural expiry                                                                                                                                                                                                                                                                                                    | Added `resultsLockedAt DateTime?` column, updated lifecycle domain guards to permit lock on expired unlocked events, set `resultsLockedAt` inside transaction, and updated Manage tab UI |
| D2  | 🔴 High  | Audit trail in-memory fallback needs full persistence validation                                                                                                                                                                                                                                                                                                      | Add migration check and verify Prisma `audit_logs` model insertion across all environments                                                                                               |
| D3  | 🔴 High  | One P0 feature has backend code but no UI: host pardon modal (Punishment PFP download & Target override complete; Discord summary copy removed)                                                                                                                                                                                                                       | Rebuild host pardon modal in Obsidian styling inside the Manage tab                                                                                                                      |
| D4  |    ✅    | **RESOLVED (2026-10-11, Session 83):** Law L6 amended to the Three-Condition Invariant — challenge-linked weekly tasks (`Task.challengeId` + soft delete) + target hours + winning team; ties never punish. `lockChallengeResults` evaluates all three conditions and records only punished members                                                                   | —                                                                                                                                                                                        |
| D5  |  🟠 Med  | Schema drift: the `feedbacks` table and the `sort_order` columns on `categories`/`tasks` were applied with `db push` and have **no migration files**. `prisma migrate deploy` on a fresh DB would produce an incomplete schema. **Partially resolved (Session 79):** `isLeave` migration (`20261010120000`) applied; CI now blocks schema changes without a migration | Generate catch-up migrations (`prisma migrate diff`) and `migrate resolve` them on existing DBs                                                                                          |
| D6  |    ✅    | **RESOLVED (2026-10-14, Session 105):** Challenge Participant Leave Budget feature implemented: `plannedLeaveDays` collected on enrollment, `usedLeaveDays` tracked transactionally on `ChallengeParticipant` upon daily study logs with `isLeave: true`. Quota enforced (`Maximum leaves taken for the challenge`).                                                  | —                                                                                                                                                                                        |
| D7  |    ✅    | **RESOLVED (2026-10-14, Session 101):** Manual leaderboard and Decimal sessionHours removed; all tracking handled via DailyStudyLog in integer seconds                                                                                                                                                                                                                | —                                                                                                                                                                                        |
| D8  |  🟡 Low  | Stale `revalidatePath("/dashboard")` calls; `DISCORD_DEV_IDS` alias; `DEFAULT_FEEDBACK_CHANNEL_ID` hardcoded                                                                                                                                                                                                                                                          | Clean up                                                                                                                                                                                 |
| D9  |  🟡 Low  | "E2E J1–J6" suite (`features/e2e/quality-matrix-j1-j6.test.ts`) mocks Prisma; there's no real browser E2E                                                                                                                                                                                                                                                             | Add Playwright journeys once the D3 UIs are back                                                                                                                                         |
| D10 |  🟡 Low  | Duplicate lockfiles (`bun.lock` + `package-lock.json`); `npm audit` reports 20 vulns (3 critical)                                                                                                                                                                                                                                                                     | Pick one package manager; run `npm audit` triage                                                                                                                                         |

---

## 4. Open Product Decisions (Require Team Sign-off)

1. **~~Goals vs Law L6~~ — ✅ Resolved (2026-10-11, Session 83):** challenge-scoped goals returned as challenge-linked tasks (`Task.challengeId`, default stamping + soft delete); Law L6 amended to the Three-Condition Accountability Invariant (weekly tasks + hours + winning team; ties never punish).
2. **~~Leave days~~ — ✅ Resolved (2026-10-14, Session 105):** Challenge participant leave budget implemented. Declared leave days (`plannedLeaveDays`) are budgeted on enrollment; logging `isLeave = true` increments `usedLeaveDays` up to quota with `"Maximum leaves taken for the challenge"`.
3. **Late enrollment while `ACTIVE`:** Is this intended? It's allowed today.
4. **Design authority:** `DESIGN.md` now documents the Obsidian system (it replaced "Cozy Study Café" on 2026-10-04). Confirm this is ratified.

---

## 5. Foundational Laws — Compliance Snapshot

| Law                        | Status | Note                                                                                                                                      |
| :------------------------- | :----: | :---------------------------------------------------------------------------------------------------------------------------------------- |
| L1 Mathematical Unity      |   ✅   | Single `Team` entity with `maxMembers`                                                                                                    |
| L2 Spreadsheet Exorcism    |   ✅   | Full-week admin override UI and auto-aggregating standings eliminate manual arithmetic                                                    |
| L3 Catch-Up Deficit        |   ✅   | `deficit.ts`; no grace passes                                                                                                             |
| L4 Discord Identity        |   ✅   | OAuth only; public spectator                                                                                                              |
| L5 Admin Override Absolute |   ✅   | `adminOverrideStudyHoursAction` + `AdminHoursOverrideModal` live in Manage tab & Leaderboard tab                                          |
| L6 Three-Condition         |   ✅   | Weekly tasks + hours + winning team; ties never punish (D4 resolved)                                                                      |
| L7 Pure Domain Isolation   |   ✅   | `domain/` folders are framework-free                                                                                                      |
| L8 Second-Level Precision  |   ✅   | 100% compliant. All durations and logs use integer seconds (`DailyStudyLogV2`); legacy `Decimal` manual leaderboard removed (D7 resolved) |
| L9 Zero-State Resilience   |   ✅   | Full boundary coverage: localized `error.tsx`, root & dynamic `not-found.tsx`, `loading.tsx` skeletons, and hardened `global-error.tsx`   |

---

## 6. Immediate Next Step (For Incoming Agent)

> [!IMPORTANT]
> **EXACT NEXT STEP (For Incoming Agent):**
>
> Review the local Wrapped diff and validate session masking with synthetic data before requesting approval to push. The release teammate owns configuration and deployment.
>
> **Christmas Home** — Review and deploy the Home changes, then verify guest and signed-in Home. The shared flag is already GLOBAL. Disable after Christmas.
>
> Keep yearly_wrapped_v1 disabled until separately authorized. The release teammate owns deployment, countdown and flags. Verify live Discord portraits in playback and PNGs, physical phone controls and audio on a targeted account before broad enablement. The flag respects the UTC release time.
>
> Keep preview private and exclude the player DOM from session replay capture. See the [operator guide](docs/yearly-wrapped/README.md). Use synthetic fixtures for development. Do not regenerate revision 1.
>
> **DS PROGRAM TRACK (separate from the product gate above):**
> Continue design-system Phase D/E — see `docs/design-system/README.md` §6.1–6.2.
> Order: ✅ DevBoard `Tabs` · ✅ `Label` (67) → **next:** `Skeleton` (~20) →
> `ScrollArea` (9) / `Avatar` (31, decide `next/image`) / `Separator` (3) / `Progress` (1)
> → per-page 9-state coverage → a11y/360px/motion sweeps → DevBoard "Design" styleguide.
>
> **TASKER TRACK (Session 163):** register commands in the dev guild
> (`npm run deploy:tasker-commands -- --guild <id>`), smoke-test `/task`, `/category`, `/help`,
> `/yapperize`, then review the `TASKER_SOURCE_DATABASE_URL` dry run before applying the
> legacy task backfill. Archive `~/Projects/tasker` only after parity is confirmed.

---

## 7. Session Changelog (Last 3–5 Sessions)

### 2026-12-24 - Wrapped playback isolation

- The authorized closing replaces the progress bar and count with an unnumbered envelope. Opening it reveals the letter and pixel art on the seasonal Wrapped backdrop. Keep recipient settings and copy outside Git.

- Isolated transient content from story payloads, previews, events and downloads. Added owner rechecks and synthetic browser coverage.
- Web typecheck, focused lint, production build and 3,597 tests passed. Eight PostgreSQL tests skipped without a disposable target. All 13 synthetic Edge cases passed across runs, including identical 360px screenshots on denial. Server configuration keys were absent from static client assets. Live session recording and physical devices remain unverified.

### 2026-12-24 - Christmas Home

- Two staggered snowfall layers cover Home, dimmed over content. Added baubles to the sprigs and hanging ornaments in wide margins. Created christmas_home_v1 as GLOBAL using the system seed creator convention and verified the audit entry. Wrapped unchanged.
- Web typecheck and production build passed. Full web tests passed with four workers and a 30s timeout (3,578 passed, 8 skipped).
- Guest Home preview at http://127.0.0.1:3222/ uses a separate copy in D:/Projects/holiday-preview-3222 and local preview_e2e. Sync further edits manually. Edge at 360px and 1280px verified layout, pointer transparency, reduced motion and forced colors. Physical devices and signed-in production remain untested.

### 2026-12-24 - Production publication

- Published 2026 revision 1 at 2026-12-23 19:52 UTC after checksum, dry run and validation. Verified all three audit actions, 49 snapshots, 28,678,303 seconds and disabled flag. Release time is December 24 at 00:00 UTC.
- Web typecheck and build passed. Four task UI timeouts in the full run passed on serial rerun (18/18 across both files).

### 2026-12-23 - R4 release verification

- Local production build, four-size gallery (15 scenes each) and all 10 reduced-motion browser tests passed.
- Tested PR #343 at `3aa244c` including current dev `17a3bac`. CI, Vercel preview build, local typecheck and 3,584 web tests passed. All eight database cases ran on disposable PostgreSQL with the dev schema plus the Wrapped migration.
- Edge passed 38/38 in one run without retries, including all 12 Wrapped cases and both previously intermittent Weekly flows at 360px. No fix applied. The protected preview was inaccessible through the connected Vercel account. Production unchanged.

- Scoped the mysql2 3.25.0 override to Prisma 7.10.1 for GHSA-f763-mv98-7rv9. Production audit reports zero vulnerabilities. Prisma validation and client generation passed. Recheck the override when upgrading Prisma.

### 2026-12-22 - R3 playback and exports

- Web typecheck, focused ESLint and production build passed. Two cockpit tests timed out at five seconds on the first run. All 3,584 tests passed on rerun with four workers and a 30-second timeout, including eight PostgreSQL cases.
- Edge passed Home → download → cross-session dismissal → Profile replay → flag rollback and visitor isolation at 360×640 and 1366×768 on disposable PostgreSQL. The synthetic gallery passed all 15 scenes at those sizes plus 1920×1080 and 683×384.
- All ten standalone tests passed. Compared every scene with its PNG at both widths and verified 1080×1920 downloads. Added failed portrait and anonymous peer comparisons for opening, teammates, buddies and finale. Pause, replay, retry, mute, visibility, silent fallback and interrupted saves passed. No player changes needed.
- Before release, sign in through live Discord and confirm current owner and eligible peer portraits in playback and PNGs. Check control edges on a physical phone and listen through headphones and phone speakers for balance, transitions and resume behavior.

Home uses one UTC date for initial rendering. Check the active challenge day boundary during release testing.

Earlier sessions are available in Git history. The restricted December 11 UTC restore reconciled, but historical hard deletions remain unverifiable.

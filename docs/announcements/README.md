# Announcements

> **Layer:** cross-app (`packages/database`, `packages/discord`, `apps/web`, `apps/ypt-bot`, `apps/tasker`)
> **Source:** GH #337

## 1. Executive Summary & Scope

Automated Discord announcements for challenge lifecycle events, managed by admins from the
web admin panel and scheduled by the ypt-bot.

| Event kind            | Fires when                                                                                                                                                          |
| :-------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CHALLENGE_CREATED`   | A host creates a challenge                                                                                                                                          |
| `TEAM_FORMATION_DONE` | Every active participant has been assigned to a team (team formats); auto-team apply starts a 60s countdown toast and auto-sends on expiry unless accepted/declined |
| `CHALLENGE_STARTED`   | `startAt` (+ offset) has passed                                                                                                                                     |
| `CHALLENGE_ENDED`     | `endAt` (+ offset) has passed, or results are locked                                                                                                                |

**Architectural guardrails**

- No new delivery mechanism: the Tasker bot posts with its existing discord.js gateway client.
- No parallel tables: everything lives in the shared schema.
- Scheduling stays in the ypt-bot, which already owns the monorepo's timer loops.
- Enqueueing is best-effort: an announcement can never fail or roll back the action that triggered it.
- Placeholder rendering, default templates and splitting logic are pure shared helpers in
  `@holdmetoit/discord/announcement` (Law L7), so web and ypt-bot produce identical payloads.

## 2. Domain State Machine & Decisions

```
web action (create / kickoff / lock) ─┐
ypt-bot scheduler (create / start / end / teams) ─┴─▶ AnnouncementOutbox ──▶ Tasker dispatcher ──▶ Discord (chunked)
                                                    ▲                         │
                                                    └──── status/attempts ◀───┘
```

- **Templates** (`AnnouncementTemplate`) hold the editable copy per kind and are keyed by
  `(kind, challengeId, format)`. `challengeId = null` is the global default and a non-null row
  is a per-challenge override; `format = null` is the shared/normal "Universal" copy, while
  `SOLOS`/`DUOS`/`TEAM_VS_TEAM` rows are format-specific variants. Resolution order:
  challenge+format -> challenge shared -> global+format -> global shared -> built-in default
  (`packages/discord/src/announcement-templates.ts`). The admin UI exposes one switch per event
  (`setAnnouncementKindEnabled`): turning off normalizes every global row for that kind to
  `enabled = false` (creating a shared disabled row when none exists) and turning on re-enables
  them all. Saving template copy preserves the existing `enabled` state and never re-enables a
  disabled event; challenge-scoped overrides (`challengeId != null`) are not edited by the
  admin page and keep their own flags.
- **Schedule** (`AnnouncementSchedule`, single `default` row) stores offsets in seconds:
  `createdLeadSec`, `teamFormationSec`, `startedOffsetSec`, `endedOffsetSec`. The admin Timing
  tab edits human-friendly values (before/at/after creation/start/end in minutes/hours/days)
  and converts them to seconds. `teamFormationSec` is retained for compatibility but is not
  read by the scheduler: manual roster completion fires via the scheduler as soon as rosters are finalized, while `applyAutoTeamPresetAction` creates a pending `TEAM_FORMATION_DONE` outbox row with `acceptReadyAt = now + 60s` and closes the modal. A top-right Sonner toast slides in with a live 60-second countdown and **Accept** / **Decline** actions: Accept is allowed immediately while the countdown runs (admin-gated `acceptTeamFormationAnnouncementAction` clears `acceptReadyAt`), Decline marks the row `SKIPPED` with the `Declined by admin` marker so its dedupe key blocks re-enqueueing, and at `0:00` Tasker claims the row automatically on its next poll. Reopening the modal re-emits the toast if a pending row exists but still renders the normal preset flow. Resetting teams deletes any pending row or declined tombstone and dismisses the toast, so the announcement is automatically declined and a later re-formation can enqueue fresh. While a future `acceptReadyAt` is set, Tasker skips the row and the scheduler skips it via the existing `teamformed:<challengeId>` dedupe key. The scheduler never auto-fires `CHALLENGE_STARTED` or `CHALLENGE_ENDED` when the scheduled milestone (`startAt`/`endAt` + offset) predates `Challenge.createdAt` — creating a challenge with a default-rounded or explicitly past start time sends only `CHALLENGE_CREATED`, not an immediate start event. The global announcements switch writes both
  `YptCronSettings.announcementsEnabled` and `AnnouncementSchedule.enabled` together.
- **Role mentions:** there is no configurable role-ID settings table or role placeholder
  variables. Admins type `@` in the title or message editor to search the Discord server's
  roles and insert canonical `<@&roleId>` markup; preview renders the live role name and
  delivery already allows role mentions referenced in the message text. The default templates
  therefore no longer contain `{PING_ROLE}`/`{PARTICIPANT_ROLE}`/`{REWARD_ROLE}`/`{WINNER_ROLE}`/
  `{LOSER_ROLE}`. Previously saved database rows may still contain those tokens; they render
  as empty strings and should be updated with `@` role mentions or reset to default copy.
  `AnnouncementSettings` was removed by migration `20261230000000_remove_announcement_role_config`.
  The YPT group invite URL is literal text in the default templates
  (`https://link.yeolpumta.com/P3R5cGU9Z3JvdXBJbnZpdGUmaWQ9NzM5MzQ3Nw==`), not a setting. The
  accountability, weekly to-do and daily to-do channel IDs are fixed constants in
  `packages/discord/src/announcement-vars.ts` (`1503063552603193403`, `1503063279423979551`,
  `1256647668739080305`) and are not editable.
- **Team roles:** `Team.discordRoleId` (nullable snowflake) feeds `{teamMentions}` and the
  per-team `{TEAM_N_ROLE}` / `{TEAM_N_*}` placeholders; editable in the challenge creator and
  the Manage tab team editor.
- **Outbox** (`AnnouncementOutbox`) holds concrete deliveries. `dedupeKey` is unique, so the
  same event can be enqueued from many places (web action, scheduler tick, lock hook) without
  creating duplicate rows. `sentParts` + `messageIds` let a retry resume a partially sent
  multi-message announcement without duplicating earlier parts. `acceptReadyAt` (nullable)
  marks a pending row awaiting admin acceptance or automatic delivery at the deadline; Tasker
  skips rows with a future `acceptReadyAt`, while `acceptTeamFormationAnnouncementAction`
  clears it immediately (after re-validating the roster), decline marks the row `SKIPPED`
  with the decline marker, and reset deletes pending rows/tombstones. `claimToken` fences the
  active worker's lease and `nextAttemptAt` defers transient retries until a later poll.
- **Delivery claim:** Tasker checks the effective global switches
  (`YptCronSettings.announcementsEnabled` and `AnnouncementSchedule.enabled`) before claiming.
  When either is off, queued rows stay `PENDING` and resume after re-enable; per-event switches
  only stop new enqueues for that kind. Tasker claims with
  `AND: [{ OR: [{ acceptReadyAt: null }, { acceptReadyAt: { lte: now } }] }, { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }]`
  plus `status: PENDING, claimedAt: null`, stores a random `claimToken`, and proceeds only when
  the guarded `updateMany` matches one row; the returned progress is re-read from the claimed
  row. Active deliveries renew `claimedAt` every 60 seconds, and all progress/terminal writes
  are fenced by `id + claimToken`. Stale claims older than 5 minutes are reclaimed and their
  token cleared, so an expired worker stops before sending another part and cannot overwrite
  the new owner. `handle.stop()` awaits the active delivery and prevents new claims during
  graceful shutdown.
- **Retry:** transient failures reset the row to `PENDING` with
  `nextAttemptAt = now + retryDelayMs` (poll interval), so one poll cannot exhaust all attempts;
  after `ANNOUNCEMENT_MAX_ATTEMPTS` it becomes `FAILED`. A missing channel is marked `SKIPPED`;
  permanent access errors are marked `FAILED`. Delivery is **at-least-once**: dedupe prevents
  duplicate enqueue and fencing prevents concurrent workers, but a crash between Discord
  accepting a part and persisting `sentParts` can resend that part.

### 2.1 Placeholder engine

`packages/discord/src/announcement-vars.ts` exports `buildAnnouncementVars(input)` and the
`ANNOUNCEMENT_PLACEHOLDERS` catalog. Both web (`apps/web/features/announcements/data/announcement-vars.ts`)
and ypt-bot (`apps/ypt-bot/src/announcement/vars.js`) load a challenge snapshot (teams,
participants, daily logs, punishment records, settings), compute scored seconds with the
platform's caps, and call the shared builder.

Placeholder tokens exist in canonical camelCase (`{challengeTitle}`, `{rosterBlock}` …) with
UPPER_SNAKE aliases (`{CHALLENGE_NAME}`, `{TEAM_1_ROLE}` …). Every placeholder in the
built-in default templates is registered; registered-but-unset values render as empty strings
(unknown typos are still left untouched so admins notice them). Role mentions are not
placeholders: use `@` autocomplete to insert `<@&roleId>` directly.

Core groups:

- **Challenge:** `challengeTitle`/`CHALLENGE_NAME`, `challengeUrl` (uses the fixed site base
  `https://holdmetoit.vercel.app`), `challengeFormat`,
  `durationDays`/`DURATION_DAYS`, `startAt`, `endAt`, Discord timestamps `START_TS`, `END_TS`,
  `DEADLINE_TS`, `PAIR_REVEAL_TS`, `TEAM_REVEAL_TS`, `FORMATION_TS`, `teamCount`, `participantCount`.
- **Limits (Platform Settings):** `maxSessionHours`/`MAX_SESSION_HRS` (from
  `maxContinuousSessionSeconds`), `maxDailyHours`/`MAX_DAILY_HRS` (from
  `maxCountedDailyStudySeconds`), `minWeeklyHours`/`MIN_WEEKLY_HRS` (from `soloMinWeeklyHours`,
  default 21h; empty string for non-SOLOS formats).
- **Links/mentions:** fixed channel mentions `accountabilityChannel`/`ACC_CHAT`,
  `weeklyTodoChannel`/`WEEKLY_TODO_CHANNEL`, `dailyTodoChannel`/`DAILY_TODO_CHANNEL`,
  and `teamMentions` (all `Team.discordRoleId` mentions). Server role mentions are inserted
  directly in message copy with `@` autocomplete (`<@&roleId>`); the removed configurable role
  placeholders (`PING_ROLE`, `PARTICIPANT_ROLE`, `REWARD_ROLE`, `WINNER_ROLE`, `LOSER_ROLE`)
  are no longer registered. HoldMeToIt URLs (`https://holdmetoit.vercel.app`) and the YPT
  group link (`https://link.yeolpumta.com/P3R5cGU9Z3JvdXBJbnZpdGUmaWQ9NzM5MzQ3Nw==`) are
  written as literal text in the template copy rather than placeholders.
- **Roster (team/duo/solo, target hours):** `rosterBlock` (aliases `PARTICIPANTS_LIST`,
  `DUOS_LIST`, `ROSTER_OR_TEAMS_BLOCK`), and indexed team slots `TEAM_1_NAME`, `TEAM_1_EMOJI`,
  `TEAM_1_ROLE`, `TEAM_1_COUNT`, `TEAM_1_TOTAL`, `TEAM_1_MEMBERS` (repeat for each team index).
- **Results (locked standings):** `winnerName`/`WINNER_NAME`, `standingsBlock` (DUOS shows
  averages), `topOverall`/`TOP_OVERALL`, `winMargin`/`MARGIN`, `topByTeam`/`TOP_BY_TEAM`,
  `incompleteUsers` (aliases `INCOMPLETE_USERS`, `INCOMPLETE_LIST`, `PUNISHMENT_LIST`),
  `WINNER_EMOJI`/`WINNER_TOTAL`, `RUNNER_UP_EMOJI`/`RUNNER_UP_NAME`/`RUNNER_UP_TOTAL`,
  `DUO_1_NAME`/`DUO_1_MEMBERS`/`DUO_1_AVG` (1–3), `TOP_N_USER`/`TOP_N_HRS`, `MVP_N_USER`/`MVP_N_HRS`,
  `OVERALL_N`/`TOP_N`, `T1_TOP_N`/`T2_TOP_N` (team index + rank), `WINNERS_BLOCK`.
- **Prose:** `formatLabel`/`FORMAT_LABEL`, `formatSummary`, `formatSpecificRule`, `rewardSummary`,
  `punishmentSummary`.

### 2.2 Message composition & delivery

`packages/discord/src/announcement.ts` composes `title\n\nbody` and splits it at paragraph,
line, or word boundaries into chunks of at most 2,000 characters (`splitAnnouncementContent` /
`buildAnnouncementMessages`), keeping mentions, custom emojis, URLs and markdown links intact.
The Tasker dispatcher sends every part in order using the shared gateway channel and records
`sentParts` + `messageIds` after each delivery.

Allowed mentions are restricted to the role IDs (`<@&id>`) and user IDs (`<@id>` / `<@!id>`)
actually present in each part (capped at 100 per category) with `parse: []`; `@everyone`/
`@here` can never be pinged.

Payload contract: `packages/discord/src/announcement.ts` (`ANNOUNCEMENT_PAYLOAD_VERSION = 1`,
`parseAnnouncementPayload`, `buildAnnouncementContent`, `renderAnnouncementTemplate`,
`buildAnnouncementMessages`). Announcements are **plain Discord messages**, not embeds.

## 3. Database Persistence Models

- `AnnouncementTemplate` (`kind`, `format`, `challengeId`, `enabled`, `channelId`, `title`, `body`, `updatedById`)
- `AnnouncementSchedule` (`id = "default"`, four offset columns, `enabled`, `updatedById`)
- `AnnouncementOutbox` (`kind`, `dedupeKey @unique`, `challengeId`, `channelId`, `payload Json`,
  `status`, `acceptReadyAt`, `attempts`, `lastError`, `claimedAt`, `claimToken`, `nextAttemptAt`,
  `sentAt`, `messageId`, `messageIds Json`, `sentParts`)
- `Team.discordRoleId` (`VARCHAR(32)`, nullable)
- `YptCronSettings.announcementsEnabled`, `announcementChannelId`, `soloMinWeeklyHours`
- Migrations: `20261230000000_remove_announcement_role_config` drops the removed
  `AnnouncementSettings` table; `20270101000000_add_outbox_accept_ready_at` adds the
  team-formation countdown gate; `20270101010000_remove_enrollment_reminder` removes the
  enrollment reminder kind, templates/outbox rows, and `YptCronSettings.enrollmentReminderLeadHours`;
  `20270102000000_add_outbox_claim_token_next_attempt_at` adds Tasker lease fencing and retry
  backoff fields.

## 4. Developer & Operator Usage Guide

- **Admin UI:** `/admin/announcements` (ADMIN+ role) is an event-first Configure workspace:
   - **Messages tab:** event rail with per-event On/Off switches (saves immediately), message
     editor with event title, "Applies to" format selector and a plain-language format note
     (no template-state badge), title/message fields with `@` server-role and `:` server-emoji
     autocomplete and an **Insert variable** picker (human descriptions, inserts canonical
     `{token}` at the caret; technical reference collapsed below), "Post to" channel combobox,
     and one commit bar ("All changes saved"/"Unsaved changes", Reset to default, Save changes).
     Unsaved drafts are kept per event/format while switching.
   - **Live preview:** debounced sample-rendered preview in a Discord-style message card with
     readable live server role/channel mentions (no "fits in one message" badge; a plain
     warning appears only when the message will split into multiple Discord messages). **Send
     test message** renders the same sample variables and sends them to the signed-in admin's
     Discord DMs, with no channel required.
   - **Timing tab:** plain-language timing rows (created/start/end offsets in before/at/after
     with minutes/hours/days; teams-formed row is static because no delay is applied) saved
     through `saveAnnouncementScheduleAction` with the minute/hour/day offsets.
   - **Delivery history tab:** challenge/event title, event name, channel and time, status labels (`Sent`, `Scheduled`, `Awaiting acceptance` for pending rows with `acceptReadyAt`, `Declined` for a declined team-formation tombstone, `Needs attention`) with icons + text, friendly errors, labelled **Retry** for `SENT`, `FAILED`, and `SKIPPED` rows (including declined tombstones), empty state, and raw error/attempts/dedupe key inside Technical details. Retry rebuilds the outbox payload and channel from the latest saved template and current challenge variables, then resets delivery progress so every message part is sent again with the latest copy.
   - **Settings tab:** default channel picker, one **Save settings** action
     (`saveAnnouncementSetupAction`), and closed Technical details with channel IDs/connection
     reason. There is no role configuration section; role mentions are inserted in the message
     editor. Header master switch toggles all announcements immediately via
     `setAnnouncementsEnabledAction` without touching unsaved settings.
- **Discord comboboxes, role mentions & autocomplete:** the admin page loads guild roles
  (`GET /guilds/{id}/roles`, excludes `@everyone`), postable channels
  (`GET /guilds/{id}/channels`, text/announcement only, grouped by category), and guild emojis
  (`GET /guilds/{id}/emojis`, best-effort so an emoji permission failure does not disable
  role/channel pickers) via Discord REST using `DISCORD_BOT_TOKEN` + `DISCORD_GUILD_ID` on the
  web app. The bot must be in the guild with `Manage Roles` (list roles), `View Channel`
  (list channels), and `Manage Emojis and Stickers` (list emojis; the existing `:name:`
  Test-send resolver uses the same endpoint). If role/channel loading fails, the page shows a
  warning and falls back to manual snowflake inputs. Unknown saved IDs are preserved as
  "unavailable" options in the comboboxes. In the title/message fields:
   - Typing `:` at the start or after whitespace opens a height-capped, scrollable server-emoji
     list; selection inserts `<:name:id>` / `<a:name:id>` plus a trailing space.
   - Typing `@` at the start or after whitespace opens a height-capped, scrollable server-role
     list (prefix matches first); selection inserts `<@&roleId>` plus a trailing space at the
     caret. The preview labels it with the live role name, and real deliveries allow the role
     mention because `buildAnnouncementAllowedMentions` extracts `<@&id>` from the message.
   - ArrowUp/ArrowDown navigate, Enter/Tab or click inserts, Escape closes. Existing markup
     (`<@&id>`) and emails do not trigger completion.
- **Platform Settings (DEV):** `/devboard?tab=platform-settings` exposes
  `soloMinWeeklyHours` (0–168h, default 21).
- **Channel resolution:** template `channelId` (override) -> `YptCronSettings.announcementChannelId`
  (default) -> env `DISCORD_ANNOUNCEMENT_CHANNEL_ID` (ypt-bot). Both web and ypt-bot resolve
  template override before default channel. No channel means no enqueue.
- **Tasker env:** `ANNOUNCEMENT_POLL_SECONDS` (default 30), `ANNOUNCEMENT_MAX_ATTEMPTS` (default 5).
- **ypt-bot env:** optional `DISCORD_ANNOUNCEMENT_CHANNEL_ID`.
- **Cron log:** the scheduler run appears in the DevBoard Cron Logs tab as job `ANNOUNCEMENTS`.
- **Test sends:** `testAnnouncementAction` uses the signed-in admin's Discord ID from the Auth.js
  session, opens/reuses the bot DM channel via `POST /users/@me/channels`, and sends the
  sample-rendered test message with the same emoji resolution and splitting logic. Test sends
  require a linked Discord account and allow DMs from the bot; failures show a friendly
  privacy-settings message in the toast. Real announcements are routed by template channel
  override -> default channel instead; the preview channel label describes that destination.
- **Manual test:** use **Send test message** with no channel selected to verify delivery in
  your Discord DMs, then kick off a real challenge to watch the outbox row move
  `PENDING -> SENT`.

## 5. Security & Authorization Rules

- Template, schedule, delivery settings and test-send writes require `requireAdminUser()` and
  are audit-logged (`ANNOUNCEMENT_*` action types; test sends record `ANNOUNCEMENT_TESTED` with
  the DM recipient). The removed `ANNOUNCEMENT_CONFIG_UPDATED` write path no longer exists.
  Role/channel/emoji REST lookups use the bot token only server-side.
- The outbox row is written by trusted server code only; Tasker renders a strict, validated
  payload and allows only the roles/users referenced in the message text.
- `lastError` stores only sanitized messages (`sanitizeTaskerError`), never raw Discord/Prisma
  internals.

## 6. Feature Lifecycle & Decommissioning

1. **Dormant deploy:** migration applied, `announcementsEnabled = false`.
2. **Targeted test:** set a test channel, enable one kind, verify delivery in the outbox log.
3. **Global GA:** enable all kinds and set the production announcement channel.
4. **Decommission:** disable in the admin panel (scheduler stops via settings hot-reload),
   keep outbox history until `CronLog`/row retention is decided.

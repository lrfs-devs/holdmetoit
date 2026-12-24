# YPT Cron & Study Limit Settings (`features/ypt-settings`)

## 1. Executive Summary & Scope

`features/ypt-settings` provides DB-backed runtime configuration overrides (`YptCronSettings`) for `@holdmetoit/ypt-bot` and `@holdmetoit/web`, editable by `DEV` users at `/devboard?tab=platform-settings`.

Precedence order everywhere:

```text
DB Override (non-null) ──▶ Environment Variable (.env) ──▶ Code Default
```

A `NULL` column in `YptCronSettings` inherits from `.env` or code defaults, allowing any override to be cleared back to its fallback at any time.

### Env-Only vs DB-Overridable Settings

- **DB-overridable:**
   - `ingestEnabled` (`boolean`, default `true`)
   - `yptGroupIds` (`string[]`, fallback `YPT_GROUP_IDS`, managed via DB / `.env`)
   - `pollIntervalSeconds` (`int`, min `5`, fallback `POLL_INTERVAL_IDLE_SEC` / `30`)
   - `maxCountedDailyStudySeconds` (`int`, default `50400` / `14:00:00`) — **Daily Leaderboard & Scoring Limit**
   - `maxDailyStudySeconds` (`int`, default `72000` / `20:00:00`) — **Full Daily Max Log Limit**
   - `maxContinuousSessionSeconds` (`int`, default `14400` / `04:00:00`) — **Continuous Live Session Cap**
   - `cronLogRetentionDays` (`int`, min `1`, fallback `CRON_LOG_RETENTION_DAYS` / `30`)
   - `backupEnabled` (`boolean`, fallback `DATABASE_BACKUP_ENABLED` / `false`)
   - `backupCatchUpEnabled` (`boolean`, fallback `DATABASE_BACKUP_CATCH_UP` / `true`)
   - `backupCatchUpDelaySeconds` (`int`, default `60`)
   - `backupRetentionDays` (`int`, min `1`, fallback `DATABASE_BACKUP_RETENTION_DAYS` / `30`)
   - `backupPrefix` (`string`, fallback `DATABASE_BACKUP_PREFIX` / `"backups"`)
   - `coinSecondsPerCoin` (`int`, min `1`, max `3600`, default `36` = 100 coins/hr) — **Economy Coin Rate**
   - `minWeeklyTargetSeconds` (`int`, min `60`, default `3600` / `1h`) — **Minimum Weekly Target**
   - `maxWeeklyTargetSeconds` (`int`, min `3600`, max `604800`, default `378000` / `105h`) — **Maximum Weekly Target**
   - `capChallengeHoursAtTarget` (`boolean`, default `true`) — **Cap Challenge Hours at Weekly Target** (caps leaderboard `totalLoggedSeconds`, team totals, and lock results at each participant's declared weekly `targetSeconds` while keeping raw daily logs intact)
   - `wrappedDisclosureAt` (`DateTime?` UTC instant, default `null` = use the Yearly Wrapped edition's built-in `releaseAt`) — **Wrapped Disclosure time**: runtime admin override for when the yearly Wrapped unlocks (a future instant holds it hidden; a reached/past instant reveals immediately) without editing the immutable published edition row or its evidence digest. The `yearly_wrapped_v1` flag, `PUBLISHED` state, owner/session and evidence checks still apply; `null` inherits the edition schedule.
- **Env-only (never stored or exposed in DB/UI):**
   - `YPT_EMAIL`, `YPT_PASSWORD`, `ACTIVE_CHALLENGE_ID`, `DATABASE_BACKUP_SCHEMAS` (plus infra/database/storage keys).

## 2. Study Limits Architecture (14h vs 20h vs 4h)

The Study Limits card separates the three daily/session caps with visual dividers and inline documentation:

1. **Daily Leaderboard & Scoring Limit (`maxCountedDailyStudySeconds`, default `14h` / `50,400s`):**
   Caps how many study seconds per calendar day count toward challenge leaderboards, catch-up deficits, lock accountability outcomes (`reconcileChallengeAccountability` and `evaluateLockOutcome`), coin rewards, and Pokémon authoritative cumulative hours.
2. **Full Daily Max Log Limit (`maxDailyStudySeconds`, default `20h` / `72,000s`):**
   Hard ceiling on raw study duration stored in `DailyStudyLog` by `ypt-bot` ingestion, manual/admin entry, and YPT sync. Invariant enforced at schema and repository boundaries: `maxCountedDailyStudySeconds <= maxDailyStudySeconds <= 86400`.
3. **Continuous Live Session Cap (`maxContinuousSessionSeconds`, default `4h` / `14,400s`):**
   Caps the elapsed duration of a single active live YPT timer session inside `ypt-bot` before adding it to recorded daily study time.

## 3. YPT Group Scope

- `yptGroupIds` defaults to `YPT_GROUP_IDS` in `.env` (or can be updated/reset directly in `YptCronSettings` in DB / audit log). The YPT Groups & Group Finder UI card was removed from Platform Settings.

## 4. Database Persistence, Dirty Saves, Cache Invalidation & Audit Trail

- **Model:** `YptCronSettings` (singleton row `id = "default"`), migrations `20261202000000_add_ypt_cron_settings`, `20261202010000_add_ypt_economy_and_target_settings`, and `20261223000000_add_wrapped_disclosure_setting`.
- **Dirty-Field-Only Saves:** `YptSettingsPanel` diffs draft values against the effective baseline (`buildDirtyYptSettingsPatch`) and submits only modified fields so unchanged settings remain `NULL` and keep inheriting `.env` or code defaults.
- **Reset All Overrides:** `Reset All` (behind an `AlertDialog` confirmation) invokes `resetAllYptSettingsAction()`, resetting all DB override columns back to `NULL` and recording a `YPT_SETTINGS_RESET_ALL` audit event.
- **Immediate Cache Invalidation:** Updating/resetting `maxCountedDailyStudySeconds` or `capChallengeHoursAtTarget` (or resetting all settings) immediately invalidates `cacheTags.challengeScoreboard(challengeId)` for all non-deleted challenges and revalidates `/`, `/devboard`, `/leaderboard`, `/challenges`, and `/wallet`.
- **Audit Trail (Law L5):** Every settings update, field reset, reset-all, or group join writes an immutable `AuditLog` record (`YPT_SETTINGS_UPDATED`, `YPT_SETTINGS_RESET_ALL`, `YPT_GROUP_JOINED`) with `targetEntityType: "YPT_SETTINGS"`, viewable in the slide-over audit drawer from `/devboard?tab=platform-settings`.

## 5. Security & Authorization

- All server actions in `features/ypt-settings/api/ypt-settings.actions.ts` enforce `requireDevUser()` (`FORBIDDEN_NOT_DEV` for non-DEV callers).
- YPT credentials (`YPT_EMAIL`, `YPT_PASSWORD`) remain server env-only and are never returned to the client or persisted in `YptCronSettings`.

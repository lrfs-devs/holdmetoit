# YPT Cron & Study Limit Settings (`features/ypt-settings`)

## 1. Executive Summary & Scope

`features/ypt-settings` provides DB-backed runtime configuration overrides (`YptCronSettings`) for `@holdmetoit/ypt-bot` and `@holdmetoit/web`, editable by `DEV` users at `/devboard?tab=platform-settings`.

Precedence order everywhere:

```text
DB Override (non-null) ──▶ Environment Variable (.env) ──▶ Code Default
```

A `NULL` column in `YptCronSettings` inherits from `.env` or code defaults, allowing any override to be cleared back to its fallback at any time.

### Env-Only vs DB-Overridable Settings

- **DB-overridable (with DevBoard UI):**
   - `ingestEnabled` (`boolean`, default `true`)
   - `yptGroupIds` (`string[]`, fallback `YPT_GROUP_IDS`)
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

## 3. YPT Group Search & Join

`YptSettingsPanel` integrates with the shared YPT service account via `ypt-js`:

- Lists joined groups (`client.groups.listJoined()`) with 1-click toggles into/out of `yptGroupIds`.
- Searches joined groups (name or ID) and public groups (`client.groups.search({ q })`) simultaneously.
- Supports joining open/PIN-protected groups (`client.groups.join(groupId, { password })`), applying to approval-gated groups (`client.groups.apply(groupId, { answers })`), or joining directly by numeric ID, optionally appending the group to `yptGroupIds`.

## 4. Database Persistence & Audit Trail

- **Model:** `YptCronSettings` (singleton row `id = "default"`), migration `20261202000000_add_ypt_cron_settings`.
- **Audit Trail (Law L5):** Every settings update, field reset, or group join writes an immutable `AuditLog` record (`YPT_SETTINGS_UPDATED`, `YPT_GROUP_JOINED`) with `targetEntityType: "YPT_SETTINGS"`.

## 5. Security & Authorization

- All server actions in `features/ypt-settings/api/ypt-settings.actions.ts` enforce `requireDevUser()` (`FORBIDDEN_NOT_DEV` for non-DEV callers).
- YPT credentials (`YPT_EMAIL`, `YPT_PASSWORD`) remain server env-only and are never returned to the client or persisted in `YptCronSettings`.

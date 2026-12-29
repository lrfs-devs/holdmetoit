# YPT Analytics Checker

A Node.js service for ingesting YPT (Yeolpumta) study group analytics into HoldMeToIt without running a timer.

## Features

- **Single Entry Point**: `npm start` runs the health endpoint, the study-log ingestion loop, the nightly database backup scheduler, and the announcement scheduler.
- **Unified Single-Grid Member Leaderboard**: Automatically consolidates all members across the configured groups/channels into a single unified grid, deduplicating members who belong to multiple groups while preserving their highest study times, live status, and group memberships.
- **Automatic Database Backups**: Nightly PostgreSQL dump at 00:00 UTC with boot-time catch-up.
- **Challenge Announcement Scheduler**: Every tick it detects due challenge lifecycle events (created, team formation done, started, ended, and the missing-enrollment reminder `enrollmentReminderLeadHours` before start) and enqueues them into `AnnouncementOutbox`, which the Tasker bot delivers to Discord. It never talks to Discord itself. Offsets, templates, placeholder settings and the channel are managed from `/admin/announcements`; runs appear in the DevBoard Cron Logs tab as `ANNOUNCEMENTS`. Each event renders the full placeholder snapshot (roster, standings, winners, top performers, team mentions) from shared `@holdmetoit/discord/announcement` builders, falling back to the built-in default templates when no DB row exists. The enrollment reminder lists website users (`User.discordId`) who are not challenge participants (excluding host/ADMIN/DEV) and is skipped when nobody is missing.

---

## Quick Start

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure the Environment

Set the following in `apps/ypt-bot/.env` (or the deployment environment):

```text
YPT_EMAIL=your-dummy-account@example.com
YPT_PASSWORD=yourpassword
YPT_GROUP_IDS=6814572,7393477
DISCORD_ANNOUNCEMENT_CHANNEL_ID=123456789012345678   # optional fallback channel
```

Startup fails fast when `YPT_EMAIL` or `YPT_PASSWORD` are missing. Other operational settings (`ingestEnabled`, `yptGroupIds`, `pollIntervalSeconds`, study limits, retention, backup toggles, `announcementsEnabled`/`announcementChannelId`, `enrollmentReminderLeadHours`, and `soloMinWeeklyHours`) can be overridden at runtime via the `YptCronSettings` table in `/devboard?tab=platform-settings` (`DB override > .env > code default`). An optional `AUTH_URL` env value is used as the `{HMTI_URL}` fallback when `AnnouncementSettings.websiteUrl` is blank.

### 3. Run the Server

```bash
npm start
```

This starts ingestion immediately, then repeats every `POLL_INTERVAL_IDLE_SEC` seconds (default `30`), and schedules the nightly backup.

---

## Health Endpoint

The service exposes a single HTTP route for hosting-platform liveness checks. It returns no account, group, or member data.

```bash
curl http://localhost:3000/health
# {"status":"ok","service":"ypt-bot","uptimeSeconds":42}
```

`GET` and `HEAD` both return `200` with matching `Content-Type`/`Content-Length` headers; `HEAD` omits the body. Any other path or method returns `404 {"error":"Not found"}`.

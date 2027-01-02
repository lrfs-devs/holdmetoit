import { runIngest } from "./ingest/run-ingest.js";
import { createHealthServer } from "./http/health-server.js";
import { env } from "./config/env.js";
import { getEffectiveSettings } from "./config/settings.js";
import { logger } from "./lib/logger.js";
import { startDailyBackupScheduler } from "./backup/scheduler.js";
import { startAnnouncementScheduler } from "./announcement/scheduler.js";
import {
   CRON_JOBS,
   pruneCronLogs,
   recordCronRun,
   recoverInterruptedRuns,
   withCronLog,
} from "./db/cron-log-repository.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Fail fast when the runtime is missing YPT account credentials in env.
 */
function validateConfig() {
   const missing = [];
   if (!env.YPT_EMAIL) missing.push("YPT_EMAIL");
   if (!env.YPT_PASSWORD) missing.push("YPT_PASSWORD");

   if (missing.length > 0) {
      throw new Error(
         `Missing required environment variables: ${missing.join(", ")}`
      );
   }
}

let ingestInFlight = false;
let firstIngest = true;
let lastPausedState = null;
let lastMissingGroupsState = null;

let activeBackupScheduler = null;
let lastBackupSignature = null;

let activeAnnouncementScheduler = null;
let lastAnnouncementSignature = null;

function syncBackupScheduler(settings) {
   const signature = JSON.stringify({
      enabled: settings.backupEnabled,
      catchUp: settings.backupCatchUpEnabled,
      delay: settings.backupCatchUpDelaySeconds,
   });

   if (signature === lastBackupSignature) {
      return;
   }

   lastBackupSignature = signature;
   if (activeBackupScheduler) {
      activeBackupScheduler.stop();
      activeBackupScheduler = null;
   }

   activeBackupScheduler = startDailyBackupScheduler({
      enabled: settings.backupEnabled,
      catchUpEnabled: settings.backupCatchUpEnabled,
      catchUpDelayMs: settings.backupCatchUpDelaySeconds * 1000,
   });
}

function syncAnnouncementScheduler(settings) {
   const signature = JSON.stringify({
      enabled: settings.announcementsEnabled,
      channelId: settings.announcementChannelId,
   });

   if (signature === lastAnnouncementSignature) {
      return;
   }

   lastAnnouncementSignature = signature;
   if (activeAnnouncementScheduler) {
      activeAnnouncementScheduler.stop();
      activeAnnouncementScheduler = null;
   }

   activeAnnouncementScheduler = startAnnouncementScheduler({
      enabled: settings.announcementsEnabled,
      tickSeconds: env.POLL_INTERVAL_IDLE_SEC,
   });
}

async function ingestTick(settings) {
   if (!settings.ingestEnabled) {
      if (lastPausedState !== true) {
         logger.info(
            "Ingest loop paused via DB settings (ingestEnabled=false)"
         );
         lastPausedState = true;
      }
      return;
   }
   lastPausedState = false;

   if (!settings.yptGroupIds.length) {
      if (lastMissingGroupsState !== true) {
         logger.warn(
            "Ingest skipped: no YPT group IDs configured in DB settings or .env"
         );
         lastMissingGroupsState = true;
      }
      return;
   }
   lastMissingGroupsState = false;

   if (ingestInFlight) {
      await recordCronRun({
         jobName: CRON_JOBS.YPT_INGEST,
         trigger: "overlap",
         summary: { reason: "previous_run_in_flight" },
      });
      logger.warn("Ingest tick skipped: previous run still in flight");
      return;
   }

   ingestInFlight = true;
   const trigger = firstIngest ? "startup" : "interval";
   firstIngest = false;

   try {
      await withCronLog(
         { jobName: CRON_JOBS.YPT_INGEST, trigger },
         ({ runId }) => runIngest({ runId, settings })
      );
   } catch (error) {
      logger.error("Ingest error", error);
   } finally {
      ingestInFlight = false;
   }
}

async function scheduleLoop() {
   let pollIntervalSeconds = env.POLL_INTERVAL_IDLE_SEC;
   try {
      const settings = await getEffectiveSettings({ forceRefresh: true });
      pollIntervalSeconds = settings.pollIntervalSeconds;
      syncBackupScheduler(settings);
      syncAnnouncementScheduler(settings);
      await ingestTick(settings);
   } catch (error) {
      logger.error("Scheduler tick error", error);
   } finally {
      const delayMs = Math.max(1, pollIntervalSeconds) * 1000;
      setTimeout(scheduleLoop, delayMs);
   }
}

/**
 * Main application entrypoint: health endpoint, ingest loop, and backups.
 */
async function startServer() {
   try {
      validateConfig();

      const initialSettings = await getEffectiveSettings({
         forceRefresh: true,
      });
      const server = createHealthServer();
      const PORT = env.PORT;

      server.listen(PORT, "0.0.0.0", () => {
         console.log(
            `\n🚀 YPT bot listening on http://localhost:${PORT} (GET|HEAD /health)\n`
         );
         syncBackupScheduler(initialSettings);
         syncAnnouncementScheduler(initialSettings);
      });

      await recoverInterruptedRuns();
      await pruneCronLogs({ settings: initialSettings });

      logger.info("Ingest loop started.", {
         intervalSeconds: initialSettings.pollIntervalSeconds,
         ingestEnabled: initialSettings.ingestEnabled,
         configuredGroups: initialSettings.yptGroupIds.length,
      });

      void scheduleLoop();
      setInterval(() => {
         void pruneCronLogs();
      }, DAY_MS).unref();
   } catch (error) {
      logger.error("Initialization error", error);
      process.exit(1);
   }
}

startServer();

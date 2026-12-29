import { randomUUID } from "node:crypto";
import { getEffectiveSettings } from "../config/settings.js";
import { logger } from "../lib/logger.js";
import { CRON_JOBS, withCronLog } from "../db/cron-log-repository.js";
import { runAnnouncementTick } from "../db/announcement-repository.js";

const DEFAULT_TICK_SECONDS = 60;
const MAX_TIMEOUT_MS = 2147483647;

/**
 * Starts the announcement scheduler. It periodically scans challenges and
 * enqueues due lifecycle announcements into AnnouncementOutbox, where the
 * Tasker bot picks them up. Returns null when disabled.
 *
 * @param {object} [options]
 * @param {Date|Function} [options.clock]
 * @param {Function} [options.run]   Override runAnnouncementTick (tests).
 * @param {Function} [options.record] Override withCronLog (tests).
 * @param {Function} [options.loadSettings] Override getEffectiveSettings (tests).
 * @param {number} [options.tickSeconds]
 * @param {object} [options.deps]    Injected db/log for the tick.
 * @param {object} [options.log]
 * @returns {{ stop: Function }|null}
 */
export function startAnnouncementScheduler(options = {}) {
   const log =
      options.log ||
      logger.child({ runId: randomUUID(), trigger: "announcement-scheduler" });
   const enabled = options.enabled ?? true;

   if (!enabled) {
      log.info("announcement_scheduler_disabled");
      return null;
   }

   const clock =
      typeof options.clock === "function"
         ? options.clock
         : () => new Date(options.clock || Date.now());
   const run = options.run || runAnnouncementTick;
   const record = options.record || withCronLog;
   const loadSettings = options.loadSettings || getEffectiveSettings;
   const tickMs =
      Math.max(1, options.tickSeconds ?? DEFAULT_TICK_SECONDS) * 1000;

   let stopped = false;
   let inFlight = false;
   let timer = null;

   const execute = async () => {
      if (stopped) return;
      if (inFlight) {
         log.warn("announcement_tick_skipped", { cause: "already_running" });
         return;
      }

      inFlight = true;
      try {
         const settings = await loadSettings({ forceRefresh: true });
         await record(
            { jobName: CRON_JOBS.ANNOUNCEMENTS, trigger: "scheduler" },
            () => run({ now: clock(), settings, deps: options.deps })
         );
      } catch (error) {
         log.error("announcement_tick_failed", { error: error.message });
      } finally {
         inFlight = false;
      }
   };

   const scheduleNext = () => {
      if (stopped) return;
      timer = setTimeout(
         () => execute().finally(scheduleNext),
         Math.min(tickMs, MAX_TIMEOUT_MS)
      );
      if (typeof timer.unref === "function") timer.unref();
   };

   scheduleNext();

   return {
      stop() {
         stopped = true;
         if (timer) clearTimeout(timer);
      },
   };
}

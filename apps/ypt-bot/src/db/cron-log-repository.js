import { randomUUID } from "node:crypto";
import { prisma } from "./client.js";
import { logger } from "../lib/logger.js";
import { getEffectiveSettings } from "../config/settings.js";

export const CRON_JOBS = {
   YPT_INGEST: "YPT_INGEST",
   DB_BACKUP: "DB_BACKUP",
};

const DAY_MS = 24 * 60 * 60 * 1000;

function truncate(value, max) {
   return String(value ?? "").slice(0, max);
}

function toJson(value) {
   if (value === null || value === undefined) {
      return null;
   }
   try {
      return JSON.parse(JSON.stringify(value));
   } catch {
      return null;
   }
}

/**
 * Cursor writes must never break the job they are recording.
 */
async function safeWrite(promise, context, log) {
   try {
      return await promise;
   } catch (error) {
      log.warn("cron_log_write_failed", {
         ...context,
         error: error.message,
      });
      return null;
   }
}

/**
 * Creates a RUNNING CronLog row, executes fn, then finalizes the row with
 * SUCCESS/FAILED/SKIPPED. When `meta.onlyOnMutationOrError` is true, skips the
 * initial RUNNING write and only inserts a single row if `shouldLogResult(result)`
 * is truthy or an error is thrown. Returns fn's result and rethrows its error.
 *
 * @param {{ jobName: string, trigger: string, runId?: string, onlyOnMutationOrError?: boolean, shouldLogResult?: (result: object) => boolean }} meta
 * @param {(context: { runId: string }) => Promise<object>} fn
 * @param {{ db?: object, log?: object }} [deps]
 */
export async function withCronLog(meta, fn, deps = {}) {
   const db = deps.db || prisma;
   const log = deps.log || logger;
   const runId = meta.runId || randomUUID();
   const startedAt = new Date();
   const onlyOnMutationOrError = Boolean(meta.onlyOnMutationOrError);

   let cronLogId = null;
   if (!onlyOnMutationOrError) {
      const created = await safeWrite(
         db.cronLog.create({
            data: {
               jobName: meta.jobName,
               runId,
               trigger: meta.trigger,
               status: "RUNNING",
               startedAt,
            },
         }),
         { jobName: meta.jobName, runId },
         log
      );
      cronLogId = created?.id || null;
   }

   try {
      const result = await fn({ runId });
      const finishedAt = new Date();
      const status = result?.skipped
         ? "SKIPPED"
         : result?.hasErrors
           ? "FAILED"
           : "SUCCESS";
      const errorMessage = result?.hasErrors
         ? truncate(
              result.errorSummary ||
                 "Partial or V2 ingest failure recorded while preserving V1 state.",
              4000
           )
         : null;
      const durationMs = finishedAt.getTime() - startedAt.getTime();

      if (onlyOnMutationOrError) {
         const shouldLog =
            typeof meta.shouldLogResult === "function"
               ? Boolean(meta.shouldLogResult(result))
               : Boolean(result?.hasMutations || result?.hasErrors);
         if (shouldLog) {
            await safeWrite(
               db.cronLog.create({
                  data: {
                     jobName: meta.jobName,
                     runId,
                     trigger: meta.trigger,
                     status,
                     startedAt,
                     finishedAt,
                     durationMs,
                     challengeId: result?.challengeId || null,
                     errorMessage,
                     summary: toJson(result),
                  },
               }),
               { jobName: meta.jobName, runId },
               log
            );
         }
      } else if (cronLogId) {
         await safeWrite(
            db.cronLog.update({
               where: { id: cronLogId },
               data: {
                  status,
                  finishedAt,
                  durationMs,
                  challengeId: result?.challengeId || null,
                  errorMessage,
                  summary: toJson(result),
               },
            }),
            { cronLogId, jobName: meta.jobName },
            log
         );
      }

      return result;
   } catch (error) {
      const finishedAt = new Date();
      const durationMs = finishedAt.getTime() - startedAt.getTime();
      const errorCode = error?.code ? truncate(error.code, 64) : null;
      const errorMessage = truncate(error?.message, 4000);

      if (onlyOnMutationOrError) {
         await safeWrite(
            db.cronLog.create({
               data: {
                  jobName: meta.jobName,
                  runId,
                  trigger: meta.trigger,
                  status: "FAILED",
                  startedAt,
                  finishedAt,
                  durationMs,
                  errorCode,
                  errorMessage,
               },
            }),
            { jobName: meta.jobName, runId },
            log
         );
      } else if (cronLogId) {
         await safeWrite(
            db.cronLog.update({
               where: { id: cronLogId },
               data: {
                  status: "FAILED",
                  finishedAt,
                  durationMs,
                  errorCode,
                  errorMessage,
               },
            }),
            { cronLogId, jobName: meta.jobName },
            log
         );
      }

      throw error;
   }
}

/**
 * Writes a completed row directly (used for overlap skips where no job runs).
 *
 * @param {{ jobName: string, trigger?: string, status?: string, runId?: string,
 *           startedAt?: Date, finishedAt?: Date, durationMs?: number,
 *           summary?: object }} entry
 */
export async function recordCronRun(entry, deps = {}) {
   const db = deps.db || prisma;
   const log = deps.log || logger;
   const now = new Date();

   return safeWrite(
      db.cronLog.create({
         data: {
            jobName: entry.jobName,
            runId: entry.runId || randomUUID(),
            trigger: entry.trigger || "overlap",
            status: entry.status || "SKIPPED",
            startedAt: entry.startedAt || now,
            finishedAt: entry.finishedAt || now,
            durationMs: entry.durationMs ?? 0,
            summary: toJson(entry.summary),
         },
      }),
      { jobName: entry.jobName },
      log
   );
}

/**
 * Marks runs left RUNNING by a terminated process as FAILED.
 * Single-instance assumption: the bot runs one process.
 */
export async function recoverInterruptedRuns(deps = {}) {
   const db = deps.db || prisma;
   const log = deps.log || logger;

   return safeWrite(
      db.cronLog.updateMany({
         where: { status: "RUNNING" },
         data: {
            status: "FAILED",
            errorCode: "INTERRUPTED",
            errorMessage: "Process exited before the run completed",
            finishedAt: new Date(),
         },
      }),
      { jobName: "recoverInterruptedRuns" },
      log
   );
}

/**
 * Deletes expired CronLog runs.
 */
export async function pruneCronLogs(deps = {}) {
   const db = deps.db || prisma;
   const log = deps.log || logger;
   const now = deps.now || new Date();
   const settings = deps.settings || (await getEffectiveSettings({ db, log }));
   const retentionDays = deps.retentionDays ?? settings.cronLogRetentionDays;

   const runCutoff = new Date(now.getTime() - retentionDays * DAY_MS);

   const runs = await safeWrite(
      db.cronLog.deleteMany({
         where: {
            startedAt: { lt: runCutoff },
            status: { not: "RUNNING" },
         },
      }),
      { jobName: "pruneCronLogs" },
      log
   );

   const summary = { runs: runs?.count || 0 };
   log.info("cron_log_pruned", summary);
   return summary;
}

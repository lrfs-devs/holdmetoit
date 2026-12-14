import { prisma } from "../db/client.js";
import { logger } from "../lib/logger.js";

export const STUDY_LOGS_V2_FLAG_KEY = "study_logs_v2";
const FEATURE_FLAG_CACHE_TTL_MS = 15_000;

const DISABLED_STATE = Object.freeze({
   key: STUDY_LOGS_V2_FLAG_KEY,
   enabled: false,
   rolloutMode: "DISABLED",
   targetUserIds: new Set(),
   readFailed: false,
});

let cachedState = null;
let cachedAt = 0;
let inflightRead = null;
let readGeneration = 0;

/**
 * Normalizes a FeatureFlag Prisma record into an evaluation state.
 * @param {object|null|undefined} row
 * @returns {{ key: string, enabled: boolean, rolloutMode: "DISABLED"|"TARGETED"|"GLOBAL", targetUserIds: Set<string> }}
 */
export function normalizeStudyLogsV2FlagRow(row) {
   if (!row || row.isDeleted) {
      return {
         ...DISABLED_STATE,
         targetUserIds: new Set(),
      };
   }

   const mode = String(row.rolloutMode || "DISABLED").toUpperCase();
   const targetUserIds = new Set(
      Array.isArray(row.targets)
         ? row.targets.map((t) => String(t.userId || "").trim()).filter(Boolean)
         : []
   );

   if (mode === "GLOBAL") {
      return {
         key: STUDY_LOGS_V2_FLAG_KEY,
         enabled: true,
         rolloutMode: "GLOBAL",
         targetUserIds,
         readFailed: false,
      };
   }

   if (mode === "TARGETED") {
      return {
         key: STUDY_LOGS_V2_FLAG_KEY,
         enabled: targetUserIds.size > 0,
         rolloutMode: "TARGETED",
         targetUserIds,
         readFailed: false,
      };
   }

   return {
      key: STUDY_LOGS_V2_FLAG_KEY,
      enabled: false,
      rolloutMode: "DISABLED",
      targetUserIds,
      readFailed: false,
   };
}

/**
 * Pure check for whether a specific HoldMeToIt userId is enabled under study_logs_v2.
 * @param {{ rolloutMode: string, targetUserIds: Set<string> }} flagState
 * @param {string|null|undefined} userId
 * @returns {boolean}
 */
export function isUserEnabledForStudyLogsV2(flagState, userId) {
   if (!flagState) return false;
   if (flagState.rolloutMode === "GLOBAL") return true;
   if (flagState.rolloutMode === "TARGETED") {
      return Boolean(userId && flagState.targetUserIds?.has(userId));
   }
   return false;
}

export function resetFeatureFlagsCache() {
   cachedState = null;
   cachedAt = 0;
   inflightRead = null;
   readGeneration++;
}

/**
 * Loads the study_logs_v2 FeatureFlag state from PostgreSQL with a short TTL cache.
 * Fails closed (DISABLED) if the database read fails or the model is unavailable.
 */
export async function getStudyLogsV2FlagState(options = {}) {
   const { forceRefresh = false, db = prisma, log = logger } = options;
   const now = Date.now();

   if (
      !forceRefresh &&
      cachedState &&
      now - cachedAt < FEATURE_FLAG_CACHE_TTL_MS
   ) {
      return cachedState;
   }

   if (!forceRefresh && inflightRead) {
      return inflightRead;
   }

   if (!db?.featureFlag?.findUnique) {
      cachedState = null;
      cachedAt = 0;
      return {
         ...DISABLED_STATE,
         targetUserIds: new Set(),
      };
   }

   const generation = ++readGeneration;
   const readPromise = (async () => {
      try {
         const row = await db.featureFlag.findUnique({
            where: { key: STUDY_LOGS_V2_FLAG_KEY },
            select: {
               key: true,
               rolloutMode: true,
               isDeleted: true,
               targets: {
                  select: { userId: true },
               },
            },
         });
         const resolved = normalizeStudyLogsV2FlagRow(row);
         if (generation === readGeneration) {
            cachedState = resolved;
            cachedAt = Date.now();
         }
         return resolved;
      } catch (error) {
         log.warn(
            "Failed to read study_logs_v2 feature flag; failing closed.",
            {
               error: error?.message || String(error),
            }
         );
         if (generation === readGeneration) {
            cachedState = null;
            cachedAt = 0;
         }
         return {
            ...DISABLED_STATE,
            targetUserIds: new Set(),
            readFailed: true,
         };
      } finally {
         if (inflightRead === readPromise) {
            inflightRead = null;
         }
      }
   })();

   inflightRead = readPromise;
   return readPromise;
}

import { prisma } from "../db/client.js";
import {
   computeChallengeDayLogDate,
   computeChallengeDayNumber,
} from "./date-buckets.js";

/**
 * In-memory session cache for DailyStudyLogV2, keyed by participantId.
 * Tracks which challengeId is currently hydrated so challenge switches reset cleanly.
 */
export class V2SessionCache {
   constructor() {
      this.challengeId = null;
      this.entries = new Map();
      this.checkedEmptyIds = new Set();
      this.disabledCleanConfirmed = false;
      this.disabledCutoffByChallengeId = new Map();
   }

   clearSessions() {
      this.challengeId = null;
      this.entries.clear();
      this.checkedEmptyIds.clear();
   }

   clear() {
      this.clearSessions();
      this.disabledCleanConfirmed = false;
      this.disabledCutoffByChallengeId.clear();
   }

   get(participantId) {
      return this.entries.get(participantId) || null;
   }

   set(participantId, state) {
      this.entries.set(participantId, state);
      this.checkedEmptyIds.delete(participantId);
   }

   delete(participantId) {
      this.entries.delete(participantId);
      this.checkedEmptyIds.delete(participantId);
   }

   values() {
      return Array.from(this.entries.values());
   }
}

export const defaultV2SessionCache = new V2SessionCache();

function toDateKey(date) {
   return new Date(date).toISOString().slice(0, 10);
}

/**
 * Converts a DailyStudyLogV2 DB row into a V2 cache entry.
 */
export function hydrateCacheEntryFromRow(row, userId, challenge) {
   const logDateKey = toDateKey(row.logDate);
   const activeMs =
      row.isOverride || !row.activeSessionStartedAt
         ? null
         : new Date(row.activeSessionStartedAt).getTime();
   const lastStartMs = row.lastSessionStartAt
      ? new Date(row.lastSessionStartAt).getTime()
      : null;
   const lastCapStoppedMs = row.lastCapStoppedAt
      ? new Date(row.lastCapStoppedAt).getTime()
      : null;
   const status = row.status || "OFFLINE";
   const rawCapAnchor =
      row.capStoppedSessionStartAt ??
      (status === "CAP_STOPPED" ? row.lastSessionStartAt : null);
   const capStoppedSessionStartMs = rawCapAnchor
      ? new Date(rawCapAnchor).getTime()
      : null;
   const creditedThroughAtMs = row.creditedThroughAt
      ? new Date(row.creditedThroughAt).getTime()
      : null;
   const provisionalSeconds = Math.max(
      0,
      Math.floor(Number(row.provisionalCreditSeconds || 0))
   );
   const provisionalYptDate = row.provisionalCreditYptDate ?? null;

   return {
      participantId: row.participantId,
      userId,
      challengeId: challenge.id,
      logDateKey,
      dayNumber:
         row.dayNumber ??
         computeChallengeDayNumber(row.logDate, challenge.startAt),
      durationSeconds: Number(row.durationSeconds || 0),
      activeSessionStartedAtMs: activeMs,
      lastSessionStartMs: lastStartMs,
      lastCapStoppedAtMs: lastCapStoppedMs,
      capStoppedSessionStartMs,
      creditedThroughAtMs,
      status,
      isOverride: Boolean(row.isOverride),
      hasPersistedRow: true,
      yptSubject: row.yptSubject || null,
      lastYptStudyDate: row.lastYptStudyDate ?? null,
      lastYptTodaySeconds: row.lastYptTodaySeconds ?? 0,
      yptDayBaselineDate: row.yptDayBaselineDate ?? null,
      yptDayBaselineSeconds: row.yptDayBaselineSeconds ?? 0,
      sessionStartYptDate: row.sessionStartYptDate ?? null,
      sessionStartYptSeconds: row.sessionStartYptSeconds ?? 0,
      provisionalCreditSeconds: provisionalSeconds,
      provisionalCreditYptDate:
         provisionalSeconds > 0 ? provisionalYptDate : null,
      provisionalCreditLogDateKey: provisionalSeconds > 0 ? logDateKey : null,
   };
}

const V2_CACHE_SELECT = {
   id: true,
   participantId: true,
   logDate: true,
   dayNumber: true,
   durationSeconds: true,
   activeSessionStartedAt: true,
   lastSessionStartAt: true,
   lastCapStoppedAt: true,
   capStoppedSessionStartAt: true,
   creditedThroughAt: true,
   status: true,
   isOverride: true,
   yptSubject: true,
   lastYptStudyDate: true,
   lastYptTodaySeconds: true,
   yptDayBaselineDate: true,
   yptDayBaselineSeconds: true,
   sessionStartYptDate: true,
   sessionStartYptSeconds: true,
   provisionalCreditSeconds: true,
   provisionalCreditYptDate: true,
};

function selectLatestRowsByParticipant(rows) {
   const selectedByParticipant = new Map();
   for (const row of rows || []) {
      const existing = selectedByParticipant.get(row.participantId);
      if (!existing) {
         selectedByParticipant.set(row.participantId, row);
         continue;
      }
      if (!existing.activeSessionStartedAt && row.activeSessionStartedAt) {
         selectedByParticipant.set(row.participantId, row);
      }
   }
   return selectedByParticipant;
}

async function fetchPersistedRowsForParticipants({
   participantIds,
   currentLogDate,
   db,
}) {
   if (participantIds.length === 0 || !db?.dailyStudyLogV2?.findMany) {
      return [];
   }

   const recentCutoffDate = new Date(
      Date.UTC(
         currentLogDate.getUTCFullYear(),
         currentLogDate.getUTCMonth(),
         currentLogDate.getUTCDate() - 2
      )
   );

   return db.dailyStudyLogV2.findMany({
      where: {
         participantId: { in: participantIds },
         OR: [
            { activeSessionStartedAt: { not: null } },
            { capStoppedSessionStartAt: { not: null } },
            { logDate: { gte: recentCutoffDate } },
         ],
      },
      orderBy: [{ logDate: "desc" }, { updatedAt: "desc" }],
      select: V2_CACHE_SELECT,
   });
}

async function syncOverrideStates({
   cache,
   challenge,
   participantIds,
   userIdByParticipantId,
   currentLogDate,
   db,
}) {
   if (participantIds.length === 0 || !db?.dailyStudyLogV2?.findMany) {
      return;
   }

   const currentLogDateKey = toDateKey(currentLogDate);
   const overrideRows = await db.dailyStudyLogV2.findMany({
      where: {
         participantId: { in: participantIds },
         logDate: currentLogDate,
         isOverride: true,
      },
      select: V2_CACHE_SELECT,
   });

   const activeOverrideIds = new Set();
   for (const row of overrideRows || []) {
      if (!row?.isOverride) continue;
      if (toDateKey(row.logDate) !== currentLogDateKey) continue;
      activeOverrideIds.add(row.participantId);
      const userId = userIdByParticipantId.get(row.participantId) || "";
      cache.set(
         row.participantId,
         hydrateCacheEntryFromRow(row, userId, challenge)
      );
   }

   // If a cached entry was marked isOverride on this day but was un-overridden in DB, evict it
   for (const entry of cache.values()) {
      if (
         entry.challengeId === challenge.id &&
         entry.isOverride &&
         entry.logDateKey === currentLogDateKey &&
         !activeOverrideIds.has(entry.participantId)
      ) {
         cache.delete(entry.participantId);
      }
   }
}

/**
 * Hydrates the cache from PostgreSQL for a challenge on startup or challenge change,
 * and keeps current-day admin isOverride state synchronized with the DB.
 * Queries only open sessions and recent days (current/previous ~2 days) instead of full history.
 */
export async function ensureV2CacheHydrated({
   cache = defaultV2SessionCache,
   challenge,
   participantMap,
   nowUtc = new Date(),
   db = prisma,
}) {
   if (!challenge?.id) return cache;

   const participantList = Array.from(participantMap.values());
   const userIdByParticipantId = new Map(
      participantList.map((p) => [p.participantId, p.userId])
   );
   const participantIds = Array.from(userIdByParticipantId.keys());
   const currentLogDate = computeChallengeDayLogDate(nowUtc, challenge.startAt);

   if (cache.challengeId === challenge.id) {
      await syncOverrideStates({
         cache,
         challenge,
         participantIds,
         userIdByParticipantId,
         currentLogDate,
         db,
      });

      const missingIds = participantIds.filter(
         (pid) => !cache.get(pid) && !cache.checkedEmptyIds?.has(pid)
      );
      if (missingIds.length > 0 && db?.dailyStudyLogV2?.findMany) {
         const missingRows = await fetchPersistedRowsForParticipants({
            participantIds: missingIds,
            currentLogDate,
            db,
         });
         const selectedMissing = selectLatestRowsByParticipant(missingRows);
         for (const [participantId, row] of selectedMissing.entries()) {
            const userId = userIdByParticipantId.get(participantId) || "";
            cache.set(
               participantId,
               hydrateCacheEntryFromRow(row, userId, challenge)
            );
         }
         for (const pid of missingIds) {
            if (!selectedMissing.has(pid)) {
               cache.checkedEmptyIds?.add(pid);
            }
         }
      }

      return cache;
   }

   cache.clear();

   if (participantIds.length === 0 || !db?.dailyStudyLogV2?.findMany) {
      cache.challengeId = challenge.id;
      return cache;
   }

   const rows = await fetchPersistedRowsForParticipants({
      participantIds,
      currentLogDate,
      db,
   });

   // Prefer open rows first, otherwise the newest logDate per participant.
   const selectedByParticipant = selectLatestRowsByParticipant(rows);

   for (const [participantId, row] of selectedByParticipant.entries()) {
      const userId = userIdByParticipantId.get(participantId) || "";
      cache.set(
         participantId,
         hydrateCacheEntryFromRow(row, userId, challenge)
      );
   }
   for (const pid of participantIds) {
      if (!selectedByParticipant.has(pid)) {
         cache.checkedEmptyIds?.add(pid);
      }
   }

   // Publish challengeId only after DB read & hydration succeed so transient read errors retry cleanly.
   cache.challengeId = challenge.id;
   return cache;
}

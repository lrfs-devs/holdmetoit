import { getChallengeDayDateKey, getChallengeDayNumber } from "./challenge-day";

const MILLISECONDS_PER_DAY = 86_400 * 1_000;

export interface OpenV2SessionRowInput {
   id: string;
   participantId: string;
   logDate: Date;
   dayNumber: number | null;
   durationSeconds: number;
   activeSessionStartedAt: Date;
   lastSessionStartAt: Date | null;
   lastCapStoppedAt: Date | null;
}

export interface V2LockFlushOverflowWrite {
   participantId: string;
   logDate: Date;
   dayNumber: number;
   addedSeconds: number;
   lastSessionStartAt: Date;
   lastCapStoppedAt: Date | null;
   capStoppedSessionStartAt: Date | null;
   status: "OFFLINE" | "CAP_STOPPED";
}

export interface V2LockFlushWritePlan {
   id: string;
   participantId: string;
   logDate: Date;
   dayNumber: number;
   durationSeconds: number;
   activeSessionStartedAt: null;
   lastCapStoppedAt: Date | null;
   capStoppedSessionStartAt: Date | null;
   status: "OFFLINE" | "CAP_STOPPED";
   overflowWrites: V2LockFlushOverflowWrite[];
}

function clampSeconds(seconds: number, maxSeconds: number): number {
   return Math.max(0, Math.min(Math.floor(seconds), maxSeconds));
}

function toUtcMidnightDate(dateKey: string): Date {
   return new Date(`${dateKey}T00:00:00.000Z`);
}

/**
 * Computes exact lock-cutoff writes for an open DailyStudyLogV2 session strictly bounded to
 * challenge.endAt (zero grace timing) and maxContinuousSessionSeconds.
 */
export function computeChallengeLockV2FlushPayload({
   openLog,
   challengeStartAt,
   challengeEndAt,
   maxDailyStudySeconds = 86_400,
   maxContinuousSessionSeconds = 14_400,
}: {
   openLog: OpenV2SessionRowInput;
   challengeStartAt: Date | string;
   challengeEndAt: Date | string;
   maxDailyStudySeconds?: number;
   maxContinuousSessionSeconds?: number;
}): V2LockFlushWritePlan {
   const challengeStartMs = new Date(challengeStartAt).getTime();
   const endMs = new Date(challengeEndAt).getTime();
   const startMs = new Date(openLog.activeSessionStartedAt).getTime();
   const continuousAnchorMs = openLog.lastSessionStartAt
      ? new Date(openLog.lastSessionStartAt).getTime()
      : startMs;

   const safeDailyCap = clampSeconds(maxDailyStudySeconds, 86_400);
   const safeContinuousCap = Math.max(
      0,
      Math.floor(maxContinuousSessionSeconds)
   );
   const maxContinuousMs = safeContinuousCap * 1_000;

   const effectiveEndMs =
      maxContinuousMs > 0
         ? Math.min(endMs, continuousAnchorMs + maxContinuousMs)
         : endMs;

   const openDayNumber =
      openLog.dayNumber ??
      Math.max(1, getChallengeDayNumber(challengeStartAt, openLog.logDate));
   const openDayBoundaryMs =
      challengeStartMs + openDayNumber * MILLISECONDS_PER_DAY;
   const hitCap =
      maxContinuousMs > 0 && endMs >= continuousAnchorMs + maxContinuousMs;

   if (effectiveEndMs <= openDayBoundaryMs) {
      const addedSeconds = Math.floor(
         Math.max(0, effectiveEndMs - startMs) / 1_000
      );
      return {
         id: openLog.id,
         participantId: openLog.participantId,
         logDate: openLog.logDate,
         dayNumber: openDayNumber,
         durationSeconds: clampSeconds(
            (openLog.durationSeconds || 0) + addedSeconds,
            safeDailyCap
         ),
         activeSessionStartedAt: null,
         lastCapStoppedAt: hitCap
            ? new Date(effectiveEndMs)
            : (openLog.lastCapStoppedAt ?? null),
         capStoppedSessionStartAt: hitCap ? new Date(continuousAnchorMs) : null,
         status: hitCap ? "CAP_STOPPED" : "OFFLINE",
         overflowWrites: [],
      };
   }

   const primaryAddedSeconds = Math.floor(
      Math.max(0, openDayBoundaryMs - startMs) / 1_000
   );
   const overflowWrites: V2LockFlushOverflowWrite[] = [];
   let cursorStartMs = Math.max(openDayBoundaryMs, startMs);
   let cursorDayNumber = openDayNumber + 1;

   while (cursorStartMs < effectiveEndMs) {
      const nextBoundaryMs =
         challengeStartMs + cursorDayNumber * MILLISECONDS_PER_DAY;
      const segEndMs = Math.min(effectiveEndMs, nextBoundaryMs);
      const isFinalSegment = segEndMs >= effectiveEndMs;
      const segSeconds = Math.floor(
         Math.max(0, segEndMs - cursorStartMs) / 1_000
      );

      if (segSeconds > 0 || isFinalSegment) {
         overflowWrites.push({
            participantId: openLog.participantId,
            logDate: toUtcMidnightDate(
               getChallengeDayDateKey(challengeStartAt, cursorDayNumber)
            ),
            dayNumber: cursorDayNumber,
            addedSeconds: clampSeconds(segSeconds, safeDailyCap),
            lastSessionStartAt: new Date(continuousAnchorMs),
            lastCapStoppedAt:
               isFinalSegment && hitCap ? new Date(effectiveEndMs) : null,
            capStoppedSessionStartAt:
               isFinalSegment && hitCap ? new Date(continuousAnchorMs) : null,
            status: isFinalSegment && hitCap ? "CAP_STOPPED" : "OFFLINE",
         });
      }

      cursorStartMs = segEndMs;
      cursorDayNumber++;
   }

   return {
      id: openLog.id,
      participantId: openLog.participantId,
      logDate: openLog.logDate,
      dayNumber: openDayNumber,
      durationSeconds: clampSeconds(
         (openLog.durationSeconds || 0) + primaryAddedSeconds,
         safeDailyCap
      ),
      activeSessionStartedAt: null,
      lastCapStoppedAt: openLog.lastCapStoppedAt ?? null,
      capStoppedSessionStartAt: null,
      status: "OFFLINE",
      overflowWrites,
   };
}

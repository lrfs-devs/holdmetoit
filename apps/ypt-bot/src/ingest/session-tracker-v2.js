import {
   clampDailyStudySeconds,
   MAX_CONTINUOUS_SESSION_SECONDS,
   MAX_DAILY_STUDY_SECONDS,
} from "../config/limits.js";
import {
   CHALLENGE_DAY_MS,
   computeChallengeDayLogDate,
   computeChallengeDayNumber,
} from "./date-buckets.js";

const SESSION_START_DRIFT_TOLERANCE_MS = 5_000;
const DAY_MS = CHALLENGE_DAY_MS;

function toUtcDateFromKey(dateKey) {
   return new Date(`${dateKey}T00:00:00.000Z`);
}

function toDateKey(date) {
   return date.toISOString().slice(0, 10);
}

function isSameSessionStart(aMs, bMs) {
   if (!aMs || !bMs) return false;
   return Math.abs(aMs - bMs) < SESSION_START_DRIFT_TOLERANCE_MS;
}

function resolveIncomingSessionStartMs(member, nowMs) {
   const raw = member?.sessionStartMs ? Number(member.sessionStartMs) : null;
   if (!raw || !Number.isFinite(raw) || raw <= 0) {
      return nowMs;
   }
   if (raw > nowMs) {
      return nowMs;
   }
   return raw;
}

function resolveDayLogDate(challengeStartAt, dayNumber) {
   const startMs = new Date(challengeStartAt).getTime();
   const bucketStart = new Date(startMs + (dayNumber - 1) * DAY_MS);
   return new Date(
      Date.UTC(
         bucketStart.getUTCFullYear(),
         bucketStart.getUTCMonth(),
         bucketStart.getUTCDate()
      )
   );
}

function deriveIdleStatus(member) {
   if (member?.isStudying && member?.isPaused) {
      return "PAUSED";
   }
   return "OFFLINE";
}

export function normalizeYptSubject(subject) {
   if (subject == null) return null;
   const normalized = String(subject).trim();
   return normalized ? normalized.slice(0, 128) : null;
}

function resolveWatermarkForYptDate(baseState, yptStudyDate) {
   if (!yptStudyDate) {
      return { baselineDate: null, baselineSeconds: 0 };
   }
   if (baseState?.yptDayBaselineDate === yptStudyDate) {
      return {
         baselineDate: yptStudyDate,
         baselineSeconds: Math.max(
            0,
            Number(baseState.yptDayBaselineSeconds || 0)
         ),
      };
   }
   return {
      baselineDate: yptStudyDate,
      baselineSeconds: 0,
   };
}

function computeNetYptTodaySeconds({
   yptTodaySeconds,
   yptStudyDate,
   baselineDate,
   baselineSeconds,
}) {
   if (!yptStudyDate || yptStudyDate !== baselineDate) {
      return yptTodaySeconds;
   }
   return Math.max(0, yptTodaySeconds - baselineSeconds);
}

function buildNextYptObservation(baseState, yptStudyDate, yptTodaySeconds) {
   if (!yptStudyDate) {
      return {
         lastYptStudyDate: baseState?.lastYptStudyDate ?? null,
         lastYptTodaySeconds: baseState?.lastYptTodaySeconds ?? 0,
      };
   }
   if (baseState?.lastYptStudyDate === yptStudyDate) {
      return {
         lastYptStudyDate: yptStudyDate,
         lastYptTodaySeconds: Math.max(
            baseState?.lastYptTodaySeconds ?? 0,
            yptTodaySeconds
         ),
      };
   }
   return {
      lastYptStudyDate: yptStudyDate,
      lastYptTodaySeconds: yptTodaySeconds,
   };
}

function attachWatermark(write, cacheState) {
   return {
      ...write,
      capStoppedSessionStartAt:
         write?.capStoppedSessionStartAt !== undefined
            ? write.capStoppedSessionStartAt
            : null,
      creditedThroughAt:
         write?.creditedThroughAt !== undefined
            ? write.creditedThroughAt
            : null,
      lastYptStudyDate: cacheState?.lastYptStudyDate ?? null,
      lastYptTodaySeconds: Math.max(
         0,
         Math.floor(Number(cacheState?.lastYptTodaySeconds || 0))
      ),
      yptDayBaselineDate: cacheState?.yptDayBaselineDate ?? null,
      yptDayBaselineSeconds: Math.max(
         0,
         Math.floor(Number(cacheState?.yptDayBaselineSeconds || 0))
      ),
      sessionStartYptDate: cacheState?.sessionStartYptDate ?? null,
      sessionStartYptSeconds: Math.max(
         0,
         Math.floor(Number(cacheState?.sessionStartYptSeconds || 0))
      ),
      provisionalCreditSeconds: Math.max(
         0,
         Math.floor(Number(cacheState?.provisionalCreditSeconds || 0))
      ),
      provisionalCreditYptDate: cacheState?.provisionalCreditYptDate ?? null,
   };
}

function resolveProvisionalContext({ baseState, yptStudyDate }) {
   const prevProvisional = Math.max(
      0,
      Math.floor(Number(baseState?.provisionalCreditSeconds || 0))
   );
   const matchesProvisional = Boolean(
      prevProvisional > 0 &&
      yptStudyDate &&
      baseState?.provisionalCreditYptDate === yptStudyDate
   );
   return {
      matchesProvisional,
      prevProvisional: matchesProvisional ? prevProvisional : 0,
   };
}

function evaluateClosedSegmentDuration({
   baseSeconds,
   segmentSeconds,
   yptTodaySeconds,
   yptStudyDate,
   sessionStartYptSeconds = 0,
   sessionStartYptDate = null,
   provisionalCreditSeconds = 0,
   provisionalCreditYptDate = null,
   maxDailyStudySeconds,
   maxContinuousSessionSeconds,
   maxSegmentSeconds = null,
   applyDailyCap = true,
}) {
   const rawBoundedSegment =
      maxContinuousSessionSeconds > 0
         ? Math.max(0, Math.min(segmentSeconds, maxContinuousSessionSeconds))
         : Math.max(0, segmentSeconds);
   const boundedSegment =
      maxSegmentSeconds != null
         ? Math.min(rawBoundedSegment, Math.max(0, maxSegmentSeconds))
         : rawBoundedSegment;
   const applyCap = (value) =>
      applyDailyCap
         ? clampDailyStudySeconds(value, maxDailyStudySeconds)
         : Math.max(0, Math.floor(value));
   const estimatedTotal = applyCap(baseSeconds + boundedSegment);

   const sameYptSessionDate = Boolean(
      yptStudyDate && sessionStartYptDate === yptStudyDate
   );
   const rawYptSessionDelta = sameYptSessionDate
      ? Math.max(0, yptTodaySeconds - sessionStartYptSeconds)
      : 0;
   const matchingProvisional =
      sameYptSessionDate &&
      provisionalCreditSeconds > 0 &&
      provisionalCreditYptDate === yptStudyDate
         ? Math.max(0, Math.floor(Number(provisionalCreditSeconds)))
         : 0;
   const absorbedProvisional = Math.min(
      rawYptSessionDelta,
      matchingProvisional
   );
   const remainingProvisional = Math.max(
      0,
      matchingProvisional - absorbedProvisional
   );
   const effectiveYptDelta = Math.max(
      0,
      rawYptSessionDelta - absorbedProvisional
   );
   const hasKnownYptDayTotal =
      sameYptSessionDate && (yptTodaySeconds > 0 || sessionStartYptSeconds > 0);

   // Fix A: If YPT stopped with zero delta on a YPT day that already has recorded study time
   // (and wasn't solely absorbing earlier provisional wall-clock credit), add +0s.
   if (
      rawYptSessionDelta === 0 &&
      hasKnownYptDayTotal &&
      absorbedProvisional === 0
   ) {
      return {
         durationSeconds: baseSeconds,
         nextProvisionalCreditSeconds: remainingProvisional,
         nextProvisionalCreditYptDate:
            remainingProvisional > 0 ? yptStudyDate : null,
      };
   }

   // If YPT changed dates mid-session or hasn't flushed this session yet, fall back to wall-clock.
   if (!sameYptSessionDate || effectiveYptDelta <= 0) {
      const addedWallClock = Math.max(0, estimatedTotal - baseSeconds);
      const trackProvisionalOnSameYptDay = Boolean(
         sameYptSessionDate &&
         (yptTodaySeconds === 0 || absorbedProvisional > 0)
      );
      const nextProvisional = trackProvisionalOnSameYptDay
         ? remainingProvisional + addedWallClock
         : remainingProvisional;
      return {
         durationSeconds: estimatedTotal,
         nextProvisionalCreditSeconds: nextProvisional,
         nextProvisionalCreditYptDate:
            nextProvisional > 0 ? yptStudyDate : null,
      };
   }

   const boundedEffectiveDelta =
      maxSegmentSeconds != null
         ? Math.min(effectiveYptDelta, Math.max(0, maxSegmentSeconds))
         : effectiveYptDelta;
   const deltaTotal = applyCap(baseSeconds + boundedEffectiveDelta);
   const maxAllowedAfterSession =
      maxContinuousSessionSeconds > 0
         ? applyCap(baseSeconds + maxContinuousSessionSeconds)
         : applyDailyCap
           ? maxDailyStudySeconds
           : Number.MAX_SAFE_INTEGER;

   // Fix D: Add YPT's net session delta to baseSeconds so earlier Challenge-day hours
   // recorded before a negative-timezone YPT reset (e.g. UTC-5 at 05:00Z) are preserved.
   return {
      durationSeconds: Math.max(
         baseSeconds,
         Math.min(deltaTotal, maxAllowedAfterSession)
      ),
      nextProvisionalCreditSeconds: remainingProvisional,
      nextProvisionalCreditYptDate:
         remainingProvisional > 0 ? yptStudyDate : null,
   };
}

function buildClosedSegmentDuration(params) {
   return evaluateClosedSegmentDuration(params).durationSeconds;
}

/**
 * Pure state-transition evaluator for DailyStudyLogV2 (Law L7).
 *
 * Emits DB write instructions ONLY when a state transition occurs:
 * - START: OFFLINE/PAUSED -> STUDYING (writes activeSessionStartedAt once)
 * - PAUSE / END: STUDYING -> PAUSED | OFFLINE (flushes durationSeconds, clears start)
 * - CAP_STOP: elapsed >= maxContinuousSessionSeconds (stops log & locks sessionStartMs)
 * - DAY_ROLLOVER: active session crosses challenge startAt + N * 24h boundary
 * - SYNC_EXTERNAL: YPT todayStudyMs increased externally while idle
 * - NOOP: 0 DB writes when idle/unchanged or steadily studying within limits
 *
 * @param {{
 *   cached: object | null | undefined,
 *   participantId: string,
 *   userId: string,
 *   member: object,
 *   nowUtc?: Date,
 *   challenge: { id: string, startAt: Date|string, endAt: Date|string },
 *   limits?: { maxDailyStudySeconds?: number, maxContinuousSessionSeconds?: number },
 * }} params
 * @returns {{ action: string, writes: Array<object>, nextCache: object, atomicTransaction?: boolean }}
 */
export function evaluateV2MemberTransition({
   cached,
   participantId,
   userId,
   member,
   nowUtc = new Date(),
   challenge,
   limits = {},
}) {
   const now = nowUtc instanceof Date ? nowUtc : new Date(nowUtc);
   const nowMs = now.getTime();
   const challengeStartMs = new Date(challenge.startAt).getTime();

   const maxDailyStudySeconds = clampDailyStudySeconds(
      limits.maxDailyStudySeconds ?? MAX_DAILY_STUDY_SECONDS,
      24 * 3600
   );
   const maxContinuousSessionSeconds = Math.max(
      0,
      Math.floor(
         Number(
            limits.maxContinuousSessionSeconds ?? MAX_CONTINUOUS_SESSION_SECONDS
         )
      )
   );
   const maxContinuousMs = maxContinuousSessionSeconds * 1000;

   const currentDayNumber = computeChallengeDayNumber(now, challenge.startAt);
   const currentLogDate = computeChallengeDayLogDate(now, challenge.startAt);
   const currentLogDateKey = toDateKey(currentLogDate);

   const yptIsStudying = Boolean(member?.isStudying);
   const yptIsPaused = Boolean(member?.isPaused);
   const yptActive = yptIsStudying && !yptIsPaused;
   const yptPaused = yptIsStudying && yptIsPaused;
   const yptSubject = yptActive
      ? normalizeYptSubject(member?.currentSubject || "Studying")
      : normalizeYptSubject(member?.currentSubject);

   const yptStudyDate = member?.studyDate ? String(member.studyDate) : null;
   const yptTodaySeconds = clampDailyStudySeconds(
      Math.floor(Math.max(0, Number(member?.todayStudyMs || 0)) / 1000),
      24 * 3600
   );
   const isSameYptDate = Boolean(
      yptStudyDate && yptStudyDate === currentLogDateKey
   );

   const baseState = cached
      ? { ...cached }
      : {
           participantId,
           userId,
           challengeId: challenge.id,
           logDateKey: currentLogDateKey,
           dayNumber: currentDayNumber,
           durationSeconds: 0,
           activeSessionStartedAtMs: null,
           lastSessionStartMs: null,
           lastCapStoppedAtMs: null,
           capStoppedSessionStartMs: null,
           creditedThroughAtMs: null,
           status: "OFFLINE",
           isOverride: false,
           hasPersistedRow: false,
           yptSubject: null,
           lastYptStudyDate: null,
           lastYptTodaySeconds: 0,
           yptDayBaselineDate: null,
           yptDayBaselineSeconds: 0,
           sessionStartYptDate: null,
           sessionStartYptSeconds: 0,
           provisionalCreditSeconds: 0,
           provisionalCreditYptDate: null,
           provisionalCreditLogDateKey: null,
        };

   const { baselineDate, baselineSeconds } = resolveWatermarkForYptDate(
      baseState,
      yptStudyDate
   );
   const yptNetTodaySeconds = computeNetYptTodaySeconds({
      yptTodaySeconds,
      yptStudyDate,
      baselineDate,
      baselineSeconds,
   });
   const yptObs = buildNextYptObservation(
      baseState,
      yptStudyDate,
      yptTodaySeconds
   );
   const currentProvisionalCtx = resolveProvisionalContext({
      baseState,
      yptStudyDate,
   });

   // 1. Law L5: Admin override protection on current day
   if (baseState.isOverride && baseState.logDateKey === currentLogDateKey) {
      const desiredStatus = yptActive
         ? "STUDYING"
         : yptPaused
           ? "PAUSED"
           : "OFFLINE";
      if (baseState.status === desiredStatus) {
         return {
            action: "NOOP",
            writes: [],
            nextCache: { ...baseState, ...yptObs },
         };
      }
      const nextCache = {
         ...baseState,
         ...yptObs,
         status: desiredStatus,
         activeSessionStartedAtMs: null,
      };
      return {
         action: "OVERRIDE_STATUS",
         writes: [
            {
               type: "UPDATE_STATUS_ONLY",
               participantId,
               logDate: currentLogDate,
               dayNumber: currentDayNumber,
               status: desiredStatus,
            },
         ],
         nextCache,
      };
   }

   // 2. Active session in cache (activeSessionStartedAtMs != null)
   if (baseState.activeSessionStartedAtMs != null) {
      const continuousAnchorMs =
         baseState.lastSessionStartMs ?? baseState.activeSessionStartedAtMs;
      const continuousDeadlineMs =
         maxContinuousMs > 0 ? continuousAnchorMs + maxContinuousMs : Infinity;
      const remainingContinuousSeconds =
         maxContinuousMs > 0
            ? Math.floor(
                 Math.max(
                    0,
                    continuousDeadlineMs - baseState.activeSessionStartedAtMs
                 ) / 1000
              )
            : null;
      const crossedDayBoundary =
         currentDayNumber > baseState.dayNumber &&
         baseState.logDateKey !== currentLogDateKey;

      // 2a-pre: Fix 1 & Fix A — If YPT already stopped/paused AND reports on the open session's
      // YPT date with either a positive net flush or an already-known YPT day total (> 0s),
      // close via END/PAUSE (bounded by maxContinuousSessionSeconds) instead of forcing a 4h CAP_STOP.
      const sameSessionYptDate = Boolean(
         yptStudyDate && baseState.sessionStartYptDate === yptStudyDate
      );
      const hasKnownYptStopTotal =
         sameSessionYptDate &&
         (yptTodaySeconds > 0 || (baseState.sessionStartYptSeconds ?? 0) > 0);
      const hasPreStopMatch =
         sameSessionYptDate &&
         (yptNetTodaySeconds > baseState.durationSeconds ||
            hasKnownYptStopTotal);

      if (!yptActive && hasPreStopMatch) {
         const segElapsedSec = Math.floor(
            Math.max(0, nowMs - baseState.activeSessionStartedAtMs) / 1000
         );
         const nextStatus = deriveIdleStatus(member);

         if (!crossedDayBoundary) {
            const closedSeg = evaluateClosedSegmentDuration({
               baseSeconds: baseState.durationSeconds,
               segmentSeconds: segElapsedSec,
               yptTodaySeconds,
               yptStudyDate,
               sessionStartYptSeconds: baseState.sessionStartYptSeconds ?? 0,
               sessionStartYptDate: baseState.sessionStartYptDate ?? null,
               provisionalCreditSeconds: currentProvisionalCtx.prevProvisional,
               provisionalCreditYptDate: yptStudyDate,
               maxDailyStudySeconds,
               maxContinuousSessionSeconds,
               maxSegmentSeconds: remainingContinuousSeconds,
            });
            const finalDurationSeconds = closedSeg.durationSeconds;

            const nextCache = {
               ...baseState,
               ...yptObs,
               yptDayBaselineDate: baselineDate,
               yptDayBaselineSeconds: baselineSeconds,
               sessionStartYptDate: null,
               sessionStartYptSeconds: 0,
               provisionalCreditSeconds: closedSeg.nextProvisionalCreditSeconds,
               provisionalCreditYptDate: closedSeg.nextProvisionalCreditYptDate,
               provisionalCreditLogDateKey:
                  closedSeg.nextProvisionalCreditSeconds > 0
                     ? baseState.logDateKey
                     : null,
               durationSeconds: finalDurationSeconds,
               activeSessionStartedAtMs: null,
               capStoppedSessionStartMs: null,
               status: nextStatus,
               hasPersistedRow: true,
               yptSubject: null,
            };

            return {
               action: yptPaused ? "PAUSE" : "END",
               writes: [
                  attachWatermark(
                     {
                        type: "UPSERT",
                        participantId,
                        logDate: toUtcDateFromKey(baseState.logDateKey),
                        dayNumber: baseState.dayNumber,
                        durationSeconds: finalDurationSeconds,
                        activeSessionStartedAt: null,
                        lastSessionStartAt: baseState.lastSessionStartMs
                           ? new Date(baseState.lastSessionStartMs)
                           : null,
                        lastCapStoppedAt: baseState.lastCapStoppedAtMs
                           ? new Date(baseState.lastCapStoppedAtMs)
                           : null,
                        status: nextStatus,
                        yptSubject: null,
                     },
                     nextCache
                  ),
               ],
               nextCache,
            };
         }

         // Pre-stop crossed challenge day boundary: cap old day at dayBoundaryMs and
         // credit any confirmed stop-time remainder to nextDayNumber, applying the daily cap
         // independently to each destination row after applying the continuous session cap.
         const dayBoundaryMs = challengeStartMs + baseState.dayNumber * DAY_MS;
         const maxOldSegSec = Math.floor(
            Math.max(0, dayBoundaryMs - baseState.activeSessionStartedAtMs) /
               1000
         );
         const closedSession = evaluateClosedSegmentDuration({
            baseSeconds: 0,
            segmentSeconds: segElapsedSec,
            yptTodaySeconds,
            yptStudyDate,
            sessionStartYptSeconds: baseState.sessionStartYptSeconds ?? 0,
            sessionStartYptDate: baseState.sessionStartYptDate ?? null,
            provisionalCreditSeconds: currentProvisionalCtx.prevProvisional,
            provisionalCreditYptDate: yptStudyDate,
            maxDailyStudySeconds,
            maxContinuousSessionSeconds,
            maxSegmentSeconds: remainingContinuousSeconds,
            applyDailyCap: false,
         });
         const oldAddedSec = Math.min(
            closedSession.durationSeconds,
            maxOldSegSec
         );
         const oldFinalDurationSeconds = clampDailyStudySeconds(
            baseState.durationSeconds + oldAddedSec,
            maxDailyStudySeconds
         );
         const remainderSec = Math.max(
            0,
            closedSession.durationSeconds - oldAddedSec
         );

         const nextDayNumber = baseState.dayNumber + 1;
         const nextDayLogDate = resolveDayLogDate(
            challenge.startAt,
            nextDayNumber
         );
         const nextDayLogDateKey = toDateKey(nextDayLogDate);
         const stayedInNextDay =
            currentDayNumber === nextDayNumber &&
            currentLogDateKey === nextDayLogDateKey;
         const nextDayDurationSeconds =
            remainderSec > 0
               ? clampDailyStudySeconds(remainderSec, maxDailyStudySeconds)
               : 0;
         const carriedYptBaselineOnPreStop = sameSessionYptDate
            ? Math.max(baselineSeconds, yptTodaySeconds)
            : yptStudyDate && yptStudyDate === baseState.lastYptStudyDate
              ? Math.max(baselineSeconds, baseState.lastYptTodaySeconds ?? 0)
              : 0;

         const nextCache = {
            ...baseState,
            ...yptObs,
            yptDayBaselineDate: yptStudyDate,
            yptDayBaselineSeconds: carriedYptBaselineOnPreStop,
            sessionStartYptDate: null,
            sessionStartYptSeconds: 0,
            provisionalCreditSeconds: 0,
            provisionalCreditYptDate: null,
            provisionalCreditLogDateKey: null,
            logDateKey: currentLogDateKey,
            dayNumber: currentDayNumber,
            durationSeconds:
               stayedInNextDay && remainderSec > 0 ? nextDayDurationSeconds : 0,
            activeSessionStartedAtMs: null,
            lastSessionStartMs: null,
            lastCapStoppedAtMs: null,
            capStoppedSessionStartMs: null,
            status: nextStatus,
            hasPersistedRow: stayedInNextDay && remainderSec > 0,
            yptSubject: null,
         };

         const writes = [
            attachWatermark(
               {
                  type: "UPSERT",
                  participantId,
                  logDate: toUtcDateFromKey(baseState.logDateKey),
                  dayNumber: baseState.dayNumber,
                  durationSeconds: oldFinalDurationSeconds,
                  activeSessionStartedAt: null,
                  lastSessionStartAt: baseState.lastSessionStartMs
                     ? new Date(baseState.lastSessionStartMs)
                     : null,
                  lastCapStoppedAt: baseState.lastCapStoppedAtMs
                     ? new Date(baseState.lastCapStoppedAtMs)
                     : null,
                  status: "OFFLINE",
                  yptSubject: null,
               },
               nextCache
            ),
         ];

         if (remainderSec > 0) {
            writes.push(
               attachWatermark(
                  {
                     type: "UPSERT",
                     participantId,
                     logDate: nextDayLogDate,
                     dayNumber: nextDayNumber,
                     durationSeconds: nextDayDurationSeconds,
                     activeSessionStartedAt: null,
                     lastSessionStartAt: null,
                     lastCapStoppedAt: null,
                     status: stayedInNextDay ? nextStatus : "OFFLINE",
                     yptSubject: null,
                  },
                  nextCache
               )
            );
         }

         return {
            action: yptPaused ? "PAUSE" : "END",
            atomicTransaction: writes.length > 1,
            writes,
            nextCache,
         };
      }

      // Resolve active session identity BEFORE checking 2a continuous deadline so a distinct
      // restarted session closes the old session at Math.min(nowMs, newStartMs, continuousDeadlineMs)
      // instead of blindly crediting a full 4h cap to an already-ended prior session.
      const hasExplicitSessionStart =
         member?.sessionStartMs != null &&
         Number.isFinite(Number(member.sessionStartMs)) &&
         Number(member.sessionStartMs) > 0;
      const incomingStartMs = resolveIncomingSessionStartMs(member, nowMs);
      const isDistinctSessionRestart = Boolean(
         yptActive &&
         hasExplicitSessionStart &&
         baseState.lastSessionStartMs != null &&
         !isSameSessionStart(incomingStartMs, baseState.lastSessionStartMs)
      );

      if (isDistinctSessionRestart) {
         const prevEndMs = Math.min(
            nowMs,
            incomingStartMs,
            continuousDeadlineMs
         );
         const oldWritesByKey = new Map();
         let closedPrevStateBaseSeconds = baseState.durationSeconds;
         let nextProvisionalSeconds = currentProvisionalCtx.prevProvisional;
         let nextProvisionalYptDate =
            nextProvisionalSeconds > 0 ? yptStudyDate : null;
         let nextProvisionalLogDateKey =
            nextProvisionalSeconds > 0 ? baseState.logDateKey : null;
         let rolledPrevBaselineSeconds = baselineSeconds;

         const prevEndDayNumber = computeChallengeDayNumber(
            new Date(Math.max(baseState.activeSessionStartedAtMs, prevEndMs)),
            challenge.startAt
         );

         if (prevEndDayNumber <= baseState.dayNumber) {
            const prevSegSec = Math.floor(
               Math.max(0, prevEndMs - baseState.activeSessionStartedAtMs) /
                  1000
            );
            const closedSeg = evaluateClosedSegmentDuration({
               baseSeconds: baseState.durationSeconds,
               segmentSeconds: prevSegSec,
               yptTodaySeconds,
               yptStudyDate,
               sessionStartYptSeconds: baseState.sessionStartYptSeconds ?? 0,
               sessionStartYptDate: baseState.sessionStartYptDate ?? null,
               provisionalCreditSeconds: nextProvisionalSeconds,
               provisionalCreditYptDate: yptStudyDate,
               maxDailyStudySeconds,
               maxContinuousSessionSeconds,
               maxSegmentSeconds: prevSegSec,
            });
            closedPrevStateBaseSeconds = closedSeg.durationSeconds;
            nextProvisionalSeconds = closedSeg.nextProvisionalCreditSeconds;
            nextProvisionalYptDate = closedSeg.nextProvisionalCreditYptDate;
            nextProvisionalLogDateKey =
               nextProvisionalSeconds > 0 ? baseState.logDateKey : null;

            oldWritesByKey.set(baseState.logDateKey, {
               type: "UPSERT",
               participantId,
               logDate: toUtcDateFromKey(baseState.logDateKey),
               dayNumber: baseState.dayNumber,
               durationSeconds: closedPrevStateBaseSeconds,
               activeSessionStartedAt: null,
               lastSessionStartAt: baseState.lastSessionStartMs
                  ? new Date(baseState.lastSessionStartMs)
                  : null,
               lastCapStoppedAt: null,
               status: "OFFLINE",
               yptSubject: baseState.yptSubject,
            });
         } else {
            let cursorMs = baseState.activeSessionStartedAtMs;
            let cursorDay = baseState.dayNumber;
            let totalOldCredited = 0;
            while (
               cursorDay <= Math.min(prevEndDayNumber, currentDayNumber) &&
               cursorMs <= prevEndMs
            ) {
               const boundaryMs = challengeStartMs + cursorDay * DAY_MS;
               const segEndMs = Math.min(prevEndMs, boundaryMs);
               const segSec = Math.floor(
                  Math.max(0, segEndMs - cursorMs) / 1000
               );
               const priorBase =
                  cursorDay === baseState.dayNumber
                     ? baseState.durationSeconds
                     : 0;
               const dayDur = clampDailyStudySeconds(
                  priorBase + segSec,
                  maxDailyStudySeconds
               );
               totalOldCredited += Math.max(0, dayDur - priorBase);
               const dayDate =
                  cursorDay === baseState.dayNumber
                     ? toUtcDateFromKey(baseState.logDateKey)
                     : resolveDayLogDate(challenge.startAt, cursorDay);
               const dayKey = toDateKey(dayDate);

               oldWritesByKey.set(dayKey, {
                  type: "UPSERT",
                  participantId,
                  logDate: dayDate,
                  dayNumber: cursorDay,
                  durationSeconds: dayDur,
                  activeSessionStartedAt: null,
                  lastSessionStartAt: baseState.lastSessionStartMs
                     ? new Date(baseState.lastSessionStartMs)
                     : null,
                  lastCapStoppedAt: null,
                  status: "OFFLINE",
                  yptSubject: baseState.yptSubject,
               });
               if (cursorDay === currentDayNumber) {
                  closedPrevStateBaseSeconds = dayDur;
               }
               if (segEndMs >= prevEndMs) break;
               cursorMs = boundaryMs;
               cursorDay++;
            }
            if (sameSessionYptDate) {
               rolledPrevBaselineSeconds = Math.max(
                  baselineSeconds,
                  (baseState.sessionStartYptSeconds ?? 0) + totalOldCredited
               );
            }
            nextProvisionalSeconds = 0;
            nextProvisionalYptDate = null;
            nextProvisionalLogDateKey = null;
         }

         const newStartDayNumber = Math.max(
            baseState.dayNumber,
            Math.min(
               currentDayNumber,
               computeChallengeDayNumber(
                  new Date(incomingStartMs),
                  challenge.startAt
               )
            )
         );
         const newStartLogDate =
            newStartDayNumber === currentDayNumber
               ? currentLogDate
               : newStartDayNumber === baseState.dayNumber
                 ? toUtcDateFromKey(baseState.logDateKey)
                 : resolveDayLogDate(challenge.startAt, newStartDayNumber);
         const newStartLogDateKey = toDateKey(newStartLogDate);
         const existingNewStartWrite = oldWritesByKey.get(newStartLogDateKey);
         const baseDurationOnNewStartDay = existingNewStartWrite
            ? existingNewStartWrite.durationSeconds
            : 0;

         const restartedElapsedMs = Math.max(0, nowMs - incomingStartMs);
         const newSessionCrossesDay =
            newStartDayNumber < currentDayNumber &&
            newStartLogDateKey !== currentLogDateKey;
         const newSessionHitsCap =
            maxContinuousMs > 0 && restartedElapsedMs >= maxContinuousMs;

         if (newSessionCrossesDay || newSessionHitsCap) {
            const reseededState = {
               ...baseState,
               ...yptObs,
               yptDayBaselineDate: yptStudyDate ?? baselineDate,
               yptDayBaselineSeconds: rolledPrevBaselineSeconds,
               sessionStartYptDate: yptStudyDate,
               sessionStartYptSeconds: sameSessionYptDate
                  ? Math.max(yptTodaySeconds, rolledPrevBaselineSeconds)
                  : yptTodaySeconds,
               provisionalCreditSeconds: nextProvisionalSeconds,
               provisionalCreditYptDate: nextProvisionalYptDate,
               provisionalCreditLogDateKey: nextProvisionalLogDateKey,
               logDateKey: newStartLogDateKey,
               dayNumber: newStartDayNumber,
               durationSeconds: baseDurationOnNewStartDay,
               activeSessionStartedAtMs: incomingStartMs,
               lastSessionStartMs: incomingStartMs,
               capStoppedSessionStartMs: null,
               hasPersistedRow: true,
               yptSubject,
            };
            const followUp = evaluateV2MemberTransition({
               cached: reseededState,
               participantId,
               userId,
               member,
               nowUtc: now,
               challenge,
               limits,
            });
            for (const w of followUp.writes) {
               oldWritesByKey.set(toDateKey(new Date(w.logDate)), w);
            }
            const mergedWrites = Array.from(oldWritesByKey.values()).map((w) =>
               attachWatermark(w, followUp.nextCache)
            );
            return {
               action: followUp.action,
               atomicTransaction:
                  followUp.atomicTransaction || mergedWrites.length > 1,
               writes: mergedWrites,
               nextCache: followUp.nextCache,
            };
         }

         const nextCache = {
            ...baseState,
            ...yptObs,
            yptDayBaselineDate: yptStudyDate ?? baselineDate,
            yptDayBaselineSeconds: rolledPrevBaselineSeconds,
            sessionStartYptDate: yptStudyDate,
            sessionStartYptSeconds: yptTodaySeconds,
            provisionalCreditSeconds: nextProvisionalSeconds,
            provisionalCreditYptDate: nextProvisionalYptDate,
            provisionalCreditLogDateKey: nextProvisionalLogDateKey,
            logDateKey: currentLogDateKey,
            dayNumber: currentDayNumber,
            durationSeconds: baseDurationOnNewStartDay,
            activeSessionStartedAtMs: incomingStartMs,
            lastSessionStartMs: incomingStartMs,
            capStoppedSessionStartMs: null,
            status: "STUDYING",
            hasPersistedRow: true,
            yptSubject,
         };

         oldWritesByKey.set(currentLogDateKey, {
            type: "UPSERT",
            participantId,
            logDate: currentLogDate,
            dayNumber: currentDayNumber,
            durationSeconds: baseDurationOnNewStartDay,
            activeSessionStartedAt: new Date(incomingStartMs),
            lastSessionStartAt: new Date(incomingStartMs),
            lastCapStoppedAt: null,
            status: "STUDYING",
            yptSubject,
         });
         const mergedWrites = Array.from(oldWritesByKey.values()).map((w) =>
            attachWatermark(w, nextCache)
         );

         return {
            action: "RESTART",
            atomicTransaction: mergedWrites.length > 1,
            writes: mergedWrites,
            nextCache,
         };
      }

      // 2a. Continuous session limit exceeded -> auto-stop the log!
      if (maxContinuousMs > 0 && nowMs >= continuousDeadlineMs) {
         const capLockAnchor =
            baseState.lastSessionStartMs ?? baseState.activeSessionStartedAtMs;

         // Check if the cap deadline happened before or after the day boundary (startAt + N * 24h).
         if (crossedDayBoundary) {
            const dayBoundaryMs =
               challengeStartMs + baseState.dayNumber * DAY_MS;

            // Carry forward baseline if YPT studyDate stayed the same across challenge day boundary
            const rolledBaselineSeconds =
               yptStudyDate &&
               (yptStudyDate === baseState.yptDayBaselineDate ||
                  yptStudyDate === baseState.lastYptStudyDate)
                  ? Math.max(
                       baselineSeconds,
                       baseState.lastYptTodaySeconds ?? 0
                    )
                  : 0;
            const rolledBaselineDate = yptStudyDate;
            const sameSessionYptDateForCarry = Boolean(
               yptStudyDate && yptStudyDate === baseState.sessionStartYptDate
            );

            if (continuousDeadlineMs <= dayBoundaryMs) {
               // Cap was hit on the previous day before rollover.
               const segSec = Math.floor(
                  Math.max(
                     0,
                     continuousDeadlineMs - baseState.activeSessionStartedAtMs
                  ) / 1000
               );
               const oldFinal = clampDailyStudySeconds(
                  baseState.durationSeconds + segSec,
                  maxDailyStudySeconds
               );

               const newDayBaselineSeconds = sameSessionYptDateForCarry
                  ? Math.max(
                       rolledBaselineSeconds,
                       (baseState.sessionStartYptSeconds ?? 0) + segSec
                    )
                  : rolledBaselineSeconds;
               const newDayNetYpt = computeNetYptTodaySeconds({
                  yptTodaySeconds,
                  yptStudyDate,
                  baselineDate: rolledBaselineDate,
                  baselineSeconds: newDayBaselineSeconds,
               });

               const writes = [
                  {
                     type: "UPSERT",
                     participantId,
                     logDate: toUtcDateFromKey(baseState.logDateKey),
                     dayNumber: baseState.dayNumber,
                     durationSeconds: oldFinal,
                     activeSessionStartedAt: null,
                     lastSessionStartAt: new Date(capLockAnchor),
                     lastCapStoppedAt: now,
                     capStoppedSessionStartAt: yptIsStudying
                        ? new Date(capLockAnchor)
                        : null,
                     status: "CAP_STOPPED",
                     yptSubject: baseState.yptSubject,
                  },
               ];

               const clampedNewDayNetYpt = clampDailyStudySeconds(
                  newDayNetYpt,
                  maxDailyStudySeconds
               );
               const syncNewDay =
                  !yptIsStudying && isSameYptDate && clampedNewDayNetYpt > 0;
               if (syncNewDay) {
                  writes.push({
                     type: "UPSERT",
                     participantId,
                     logDate: currentLogDate,
                     dayNumber: currentDayNumber,
                     durationSeconds: clampedNewDayNetYpt,
                     activeSessionStartedAt: null,
                     lastSessionStartAt: null,
                     lastCapStoppedAt: null,
                     capStoppedSessionStartAt: null,
                     status: deriveIdleStatus(member),
                     yptSubject: null,
                  });
               }

               const nextCache = {
                  ...baseState,
                  ...yptObs,
                  yptDayBaselineDate: rolledBaselineDate,
                  yptDayBaselineSeconds: newDayBaselineSeconds,
                  sessionStartYptDate: null,
                  sessionStartYptSeconds: 0,
                  provisionalCreditSeconds: 0,
                  provisionalCreditYptDate: null,
                  provisionalCreditLogDateKey: null,
                  logDateKey: currentLogDateKey,
                  dayNumber: currentDayNumber,
                  durationSeconds: syncNewDay ? clampedNewDayNetYpt : 0,
                  activeSessionStartedAtMs: null,
                  lastSessionStartMs: yptIsStudying ? capLockAnchor : null,
                  lastCapStoppedAtMs: null,
                  capStoppedSessionStartMs: yptIsStudying
                     ? capLockAnchor
                     : null,
                  status: yptIsStudying
                     ? "CAP_STOPPED"
                     : deriveIdleStatus(member),
                  hasPersistedRow: syncNewDay,
                  yptSubject: null,
               };

               return {
                  action: "CAP_STOP",
                  atomicTransaction: writes.length > 1,
                  writes: writes.map((w) => attachWatermark(w, nextCache)),
                  nextCache,
               };
            }

            // Split across day boundary up to continuousDeadlineMs.
            // Overflow segment strictly belongs to nextDayNumber = baseState.dayNumber + 1
            // (anchored at event.startAt + baseState.dayNumber * 24h), NOT currentDayNumber!
            const oldSegSec = Math.floor(
               Math.max(0, dayBoundaryMs - baseState.activeSessionStartedAtMs) /
                  1000
            );
            const oldFinal = clampDailyStudySeconds(
               baseState.durationSeconds + oldSegSec,
               maxDailyStudySeconds
            );

            const nextDayNumber = baseState.dayNumber + 1;
            const nextDayLogDate = resolveDayLogDate(
               challenge.startAt,
               nextDayNumber
            );
            const nextDayLogDateKey = toDateKey(nextDayLogDate);

            const newDaySegSec = Math.floor(
               Math.max(0, continuousDeadlineMs - dayBoundaryMs) / 1000
            );
            const newFinal = clampDailyStudySeconds(
               newDaySegSec,
               maxDailyStudySeconds
            );

            const newDayBaselineSeconds = sameSessionYptDateForCarry
               ? Math.max(
                    rolledBaselineSeconds,
                    (baseState.sessionStartYptSeconds ?? 0) +
                       oldSegSec +
                       newDaySegSec
                 )
               : rolledBaselineSeconds;

            const writes = [
               {
                  type: "UPSERT",
                  participantId,
                  logDate: toUtcDateFromKey(baseState.logDateKey),
                  dayNumber: baseState.dayNumber,
                  durationSeconds: oldFinal,
                  activeSessionStartedAt: null,
                  lastSessionStartAt: new Date(capLockAnchor),
                  lastCapStoppedAt: null,
                  capStoppedSessionStartAt: null,
                  status: "OFFLINE",
                  yptSubject: baseState.yptSubject,
               },
               {
                  type: "UPSERT",
                  participantId,
                  logDate: nextDayLogDate,
                  dayNumber: nextDayNumber,
                  durationSeconds: newFinal,
                  activeSessionStartedAt: null,
                  lastSessionStartAt: new Date(capLockAnchor),
                  lastCapStoppedAt: now,
                  capStoppedSessionStartAt: yptIsStudying
                     ? new Date(capLockAnchor)
                     : null,
                  status:
                     currentDayNumber === nextDayNumber && yptIsStudying
                        ? "CAP_STOPPED"
                        : "OFFLINE",
                  yptSubject: baseState.yptSubject,
               },
            ];

            const stayedInNextDay =
               currentDayNumber === nextDayNumber &&
               currentLogDateKey === nextDayLogDateKey;
            const postCapNetYpt = computeNetYptTodaySeconds({
               yptTodaySeconds,
               yptStudyDate,
               baselineDate: rolledBaselineDate,
               baselineSeconds: newDayBaselineSeconds,
            });
            const clampedPostCapNetYpt = clampDailyStudySeconds(
               postCapNetYpt,
               maxDailyStudySeconds
            );
            const syncCurrentDay =
               !stayedInNextDay &&
               !yptIsStudying &&
               isSameYptDate &&
               clampedPostCapNetYpt > 0;

            if (syncCurrentDay) {
               writes.push({
                  type: "UPSERT",
                  participantId,
                  logDate: currentLogDate,
                  dayNumber: currentDayNumber,
                  durationSeconds: clampedPostCapNetYpt,
                  activeSessionStartedAt: null,
                  lastSessionStartAt: null,
                  lastCapStoppedAt: null,
                  capStoppedSessionStartAt: null,
                  status: deriveIdleStatus(member),
                  yptSubject: null,
               });
            }

            const nextCache = {
               ...baseState,
               ...yptObs,
               yptDayBaselineDate: rolledBaselineDate,
               yptDayBaselineSeconds: newDayBaselineSeconds,
               sessionStartYptDate: null,
               sessionStartYptSeconds: 0,
               provisionalCreditSeconds: 0,
               provisionalCreditYptDate: null,
               provisionalCreditLogDateKey: null,
               logDateKey: currentLogDateKey,
               dayNumber: currentDayNumber,
               durationSeconds: stayedInNextDay
                  ? newFinal
                  : syncCurrentDay
                    ? clampedPostCapNetYpt
                    : 0,
               activeSessionStartedAtMs: null,
               lastSessionStartMs: capLockAnchor,
               lastCapStoppedAtMs: stayedInNextDay ? nowMs : null,
               capStoppedSessionStartMs: yptIsStudying ? capLockAnchor : null,
               status: yptIsStudying ? "CAP_STOPPED" : deriveIdleStatus(member),
               hasPersistedRow: stayedInNextDay || syncCurrentDay,
               yptSubject: null,
            };

            return {
               action: "CAP_STOP_ROLLOVER",
               atomicTransaction: true,
               writes: writes.map((w) => attachWatermark(w, nextCache)),
               nextCache,
            };
         }

         // Same day: hit maxContinuousSessionSeconds -> stop the log immediately
         const segSec = Math.floor(
            Math.max(
               0,
               continuousDeadlineMs - baseState.activeSessionStartedAtMs
            ) / 1000
         );
         const finalSeconds = clampDailyStudySeconds(
            baseState.durationSeconds + segSec,
            maxDailyStudySeconds
         );
         const capAddedSec = Math.max(
            0,
            finalSeconds - baseState.durationSeconds
         );
         const capAlreadyFlushed = sameSessionYptDate
            ? Math.max(
                 0,
                 yptTodaySeconds - (baseState.sessionStartYptSeconds ?? 0)
              )
            : 0;
         const nextProvisionalCap = sameSessionYptDate
            ? Math.max(
                 0,
                 currentProvisionalCtx.prevProvisional +
                    Math.max(0, capAddedSec - capAlreadyFlushed)
              )
            : 0;

         const nextCache = {
            ...baseState,
            ...yptObs,
            yptDayBaselineDate: baselineDate,
            yptDayBaselineSeconds: baselineSeconds,
            sessionStartYptDate: null,
            sessionStartYptSeconds: 0,
            provisionalCreditSeconds: nextProvisionalCap,
            provisionalCreditYptDate:
               nextProvisionalCap > 0 ? yptStudyDate : null,
            provisionalCreditLogDateKey:
               nextProvisionalCap > 0 ? baseState.logDateKey : null,
            durationSeconds: finalSeconds,
            activeSessionStartedAtMs: null,
            lastSessionStartMs: capLockAnchor,
            lastCapStoppedAtMs: nowMs,
            capStoppedSessionStartMs: yptIsStudying ? capLockAnchor : null,
            status: yptIsStudying ? "CAP_STOPPED" : "OFFLINE",
            hasPersistedRow: true,
         };

         return {
            action: "CAP_STOP",
            writes: [
               attachWatermark(
                  {
                     type: "UPSERT",
                     participantId,
                     logDate: toUtcDateFromKey(baseState.logDateKey),
                     dayNumber: baseState.dayNumber,
                     durationSeconds: finalSeconds,
                     activeSessionStartedAt: null,
                     lastSessionStartAt: new Date(capLockAnchor),
                     lastCapStoppedAt: now,
                     capStoppedSessionStartAt: yptIsStudying
                        ? new Date(capLockAnchor)
                        : null,
                     status: yptIsStudying ? "CAP_STOPPED" : "OFFLINE",
                     yptSubject: baseState.yptSubject,
                  },
                  nextCache
               ),
            ],
            nextCache,
         };
      }

      // 2b. Challenge day boundary crossed while actively studying (under continuous limit)
      if (crossedDayBoundary) {
         const dayBoundaryMs = challengeStartMs + baseState.dayNumber * DAY_MS;

         // Anchor new day start to the exact boundary (or current day start if multi-day skip)
         const currentDayStartMs =
            challengeStartMs + (currentDayNumber - 1) * DAY_MS;
         const newDayAnchorMs = Math.max(dayBoundaryMs, currentDayStartMs);
         const elapsedBeforeCurrentDaySec = Math.floor(
            Math.max(0, newDayAnchorMs - baseState.activeSessionStartedAtMs) /
               1000
         );
         const oldSegSec = Math.floor(
            Math.max(0, dayBoundaryMs - baseState.activeSessionStartedAtMs) /
               1000
         );
         const oldFinal = clampDailyStudySeconds(
            baseState.durationSeconds + oldSegSec,
            maxDailyStudySeconds
         );

         // Carry watermark forward when challenge day rolls over while YPT studyDate stays identical
         const rolledBaselineDate = yptStudyDate;
         const carriedYptBaseline =
            yptStudyDate &&
            (yptStudyDate === baseState.yptDayBaselineDate ||
               yptStudyDate === baseState.lastYptStudyDate)
               ? Math.max(
                    baselineSeconds,
                    (baseState.sessionStartYptSeconds ?? 0) +
                       (yptActive ? elapsedBeforeCurrentDaySec : oldSegSec)
                 )
               : 0;
         const newDayNetYpt = computeNetYptTodaySeconds({
            yptTodaySeconds,
            yptStudyDate,
            baselineDate: rolledBaselineDate,
            baselineSeconds: carriedYptBaseline,
         });

         if (yptActive) {
            const sameYptRolloverDate = Boolean(
               yptStudyDate && yptStudyDate === baseState.sessionStartYptDate
            );
            const rolloverSessionStartYptSeconds = sameYptRolloverDate
               ? Math.max(yptTodaySeconds, carriedYptBaseline)
               : yptTodaySeconds;
            const rolloverLastYptTodaySeconds = sameYptRolloverDate
               ? Math.max(yptObs.lastYptTodaySeconds, carriedYptBaseline)
               : yptObs.lastYptTodaySeconds;

            const nextCache = {
               ...baseState,
               ...yptObs,
               lastYptTodaySeconds: rolloverLastYptTodaySeconds,
               yptDayBaselineDate: rolledBaselineDate,
               yptDayBaselineSeconds: carriedYptBaseline,
               sessionStartYptDate: yptStudyDate,
               sessionStartYptSeconds: rolloverSessionStartYptSeconds,
               logDateKey: currentLogDateKey,
               dayNumber: currentDayNumber,
               durationSeconds: 0,
               activeSessionStartedAtMs: newDayAnchorMs,
               lastSessionStartMs:
                  baseState.lastSessionStartMs ??
                  member?.sessionStartMs ??
                  newDayAnchorMs,
               capStoppedSessionStartMs: null,
               status: "STUDYING",
               hasPersistedRow: true,
               yptSubject,
            };

            const rolloverWrites = [];
            for (
               let cursorDay = baseState.dayNumber;
               cursorDay < currentDayNumber;
               cursorDay++
            ) {
               const isFirstDay = cursorDay === baseState.dayNumber;
               const segStartMs = isFirstDay
                  ? baseState.activeSessionStartedAtMs
                  : challengeStartMs + (cursorDay - 1) * DAY_MS;
               const segEndMs = challengeStartMs + cursorDay * DAY_MS;
               const segSec = Math.floor(
                  Math.max(0, segEndMs - segStartMs) / 1000
               );
               const dayDur = clampDailyStudySeconds(
                  (isFirstDay ? baseState.durationSeconds : 0) + segSec,
                  maxDailyStudySeconds
               );
               const dayLogDate = isFirstDay
                  ? toUtcDateFromKey(baseState.logDateKey)
                  : resolveDayLogDate(challenge.startAt, cursorDay);

               rolloverWrites.push(
                  attachWatermark(
                     {
                        type: "UPSERT",
                        participantId,
                        logDate: dayLogDate,
                        dayNumber: cursorDay,
                        durationSeconds: dayDur,
                        activeSessionStartedAt: null,
                        lastSessionStartAt: baseState.lastSessionStartMs
                           ? new Date(baseState.lastSessionStartMs)
                           : null,
                        lastCapStoppedAt: null,
                        status: "OFFLINE",
                        yptSubject: baseState.yptSubject,
                     },
                     nextCache
                  )
               );
            }

            rolloverWrites.push(
               attachWatermark(
                  {
                     type: "UPSERT",
                     participantId,
                     logDate: currentLogDate,
                     dayNumber: currentDayNumber,
                     durationSeconds: 0,
                     activeSessionStartedAt: new Date(newDayAnchorMs),
                     lastSessionStartAt: new Date(nextCache.lastSessionStartMs),
                     lastCapStoppedAt: null,
                     status: "STUDYING",
                     yptSubject,
                  },
                  nextCache
               )
            );

            return {
               action: "DAY_ROLLOVER",
               atomicTransaction: true,
               writes: rolloverWrites,
               nextCache,
            };
         }

         // User stopped/paused across the boundary -> finalize old day only
         const endStatus = deriveIdleStatus(member);
         const clampedNewDayNetYpt = clampDailyStudySeconds(
            newDayNetYpt,
            maxDailyStudySeconds
         );
         const persistNewDay = isSameYptDate && clampedNewDayNetYpt > 0;
         const nextCache = {
            ...baseState,
            ...yptObs,
            yptDayBaselineDate: rolledBaselineDate,
            yptDayBaselineSeconds: carriedYptBaseline,
            sessionStartYptDate: null,
            sessionStartYptSeconds: 0,
            logDateKey: currentLogDateKey,
            dayNumber: currentDayNumber,
            durationSeconds: persistNewDay ? clampedNewDayNetYpt : 0,
            activeSessionStartedAtMs: null,
            lastSessionStartMs: null,
            capStoppedSessionStartMs: null,
            creditedThroughAtMs: null,
            status: endStatus,
            hasPersistedRow: persistNewDay,
            yptSubject: null,
         };

         const writes = [
            attachWatermark(
               {
                  type: "UPSERT",
                  participantId,
                  logDate: toUtcDateFromKey(baseState.logDateKey),
                  dayNumber: baseState.dayNumber,
                  durationSeconds: oldFinal,
                  activeSessionStartedAt: null,
                  lastSessionStartAt: baseState.lastSessionStartMs
                     ? new Date(baseState.lastSessionStartMs)
                     : null,
                  lastCapStoppedAt: null,
                  status: "OFFLINE",
                  yptSubject: baseState.yptSubject,
               },
               nextCache
            ),
         ];

         if (persistNewDay) {
            writes.push(
               attachWatermark(
                  {
                     type: "UPSERT",
                     participantId,
                     logDate: currentLogDate,
                     dayNumber: currentDayNumber,
                     durationSeconds: clampedNewDayNetYpt,
                     activeSessionStartedAt: null,
                     lastSessionStartAt: null,
                     lastCapStoppedAt: null,
                     status: endStatus,
                     yptSubject: null,
                  },
                  nextCache
               )
            );
         }

         return {
            action: "DAY_ROLLOVER",
            atomicTransaction: writes.length > 1,
            writes,
            nextCache,
         };
      }

      // 2c. Still actively studying on the same day (distinct RESTART already handled before 2a)
      if (yptActive) {
         return {
            action: "NOOP",
            writes: [],
            nextCache: { ...baseState, ...yptObs },
         };
      }

      // 2d. Session paused or ended (STUDYING -> PAUSED | OFFLINE)
      const segElapsedSec = Math.floor(
         Math.max(0, nowMs - baseState.activeSessionStartedAtMs) / 1000
      );
      const closedSeg = evaluateClosedSegmentDuration({
         baseSeconds: baseState.durationSeconds,
         segmentSeconds: segElapsedSec,
         yptTodaySeconds,
         yptStudyDate,
         sessionStartYptSeconds: baseState.sessionStartYptSeconds ?? 0,
         sessionStartYptDate: baseState.sessionStartYptDate ?? null,
         provisionalCreditSeconds: currentProvisionalCtx.prevProvisional,
         provisionalCreditYptDate: yptStudyDate,
         maxDailyStudySeconds,
         maxContinuousSessionSeconds,
         maxSegmentSeconds: remainingContinuousSeconds,
      });
      const finalDurationSeconds = closedSeg.durationSeconds;
      const nextStatus = deriveIdleStatus(member);

      const nextCache = {
         ...baseState,
         ...yptObs,
         yptDayBaselineDate: baselineDate,
         yptDayBaselineSeconds: baselineSeconds,
         sessionStartYptDate: null,
         sessionStartYptSeconds: 0,
         provisionalCreditSeconds: closedSeg.nextProvisionalCreditSeconds,
         provisionalCreditYptDate: closedSeg.nextProvisionalCreditYptDate,
         provisionalCreditLogDateKey:
            closedSeg.nextProvisionalCreditSeconds > 0
               ? baseState.logDateKey
               : null,
         durationSeconds: finalDurationSeconds,
         activeSessionStartedAtMs: null,
         capStoppedSessionStartMs: null,
         status: nextStatus,
         hasPersistedRow: true,
         yptSubject: null,
      };

      return {
         action: yptPaused ? "PAUSE" : "END",
         writes: [
            attachWatermark(
               {
                  type: "UPSERT",
                  participantId,
                  logDate: toUtcDateFromKey(baseState.logDateKey),
                  dayNumber: baseState.dayNumber,
                  durationSeconds: finalDurationSeconds,
                  activeSessionStartedAt: null,
                  lastSessionStartAt: baseState.lastSessionStartMs
                     ? new Date(baseState.lastSessionStartMs)
                     : null,
                  lastCapStoppedAt: baseState.lastCapStoppedAtMs
                     ? new Date(baseState.lastCapStoppedAtMs)
                     : null,
                  status: nextStatus,
                  yptSubject: null,
               },
               nextCache
            ),
         ],
         nextCache,
      };
   }

   // 3. No active session in cache (OFFLINE, PAUSED, CAP_STOPPED, or fresh)
   // Roll cache day bucket forward if idle across challenge day boundary (startAt + N * 24h)
   const rolledIdleDay = baseState.logDateKey !== currentLogDateKey;
   const idleBaselineDate = rolledIdleDay ? yptStudyDate : baselineDate;
   const idleBaselineSeconds = rolledIdleDay
      ? yptStudyDate &&
        (yptStudyDate === baseState.yptDayBaselineDate ||
           yptStudyDate === baseState.lastYptStudyDate)
         ? Math.max(baselineSeconds, baseState.lastYptTodaySeconds ?? 0)
         : 0
      : baselineSeconds;

   const priorObservedOnYptDate =
      yptStudyDate && baseState.lastYptStudyDate === yptStudyDate
         ? Math.max(0, Number(baseState.lastYptTodaySeconds || 0))
         : 0;
   const priorSeenOnYptDate = Math.max(
      priorObservedOnYptDate,
      idleBaselineDate && idleBaselineDate === yptStudyDate
         ? idleBaselineSeconds
         : 0
   );
   const idleYptDelta = yptStudyDate
      ? Math.max(0, yptTodaySeconds - priorSeenOnYptDate)
      : 0;
   const canApplyIdleYptDelta = Boolean(
      yptStudyDate &&
      (isSameYptDate || baseState.lastYptStudyDate === yptStudyDate)
   );

   const matchesProvisionalScope = Boolean(
      baseState.provisionalCreditSeconds > 0 &&
      yptStudyDate &&
      baseState.provisionalCreditYptDate &&
      baseState.provisionalCreditYptDate === yptStudyDate
   );
   const absorbedProvisional =
      canApplyIdleYptDelta && matchesProvisionalScope
         ? Math.min(idleYptDelta, baseState.provisionalCreditSeconds)
         : 0;
   const billableIdleYptDelta = Math.max(0, idleYptDelta - absorbedProvisional);
   const preserveUnseenProvisional = Boolean(
      !yptStudyDate &&
      baseState.provisionalCreditSeconds > 0 &&
      baseState.provisionalCreditYptDate
   );
   const remainingProvisionalSeconds = matchesProvisionalScope
      ? Math.max(0, baseState.provisionalCreditSeconds - absorbedProvisional)
      : preserveUnseenProvisional
        ? Math.max(
             0,
             Math.floor(Number(baseState.provisionalCreditSeconds || 0))
          )
        : 0;
   const remainingProvisionalYptDate =
      remainingProvisionalSeconds > 0
         ? baseState.provisionalCreditYptDate
         : null;
   const remainingProvisionalLogDateKey =
      remainingProvisionalSeconds > 0
         ? baseState.provisionalCreditLogDateKey
         : null;

   const prevHadCapStopIdentity =
      baseState.status === "CAP_STOPPED" ||
      baseState.capStoppedSessionStartMs != null;
   const needsPersistedCapUnlockOnPrevRow = Boolean(
      rolledIdleDay &&
      !yptIsStudying &&
      baseState.hasPersistedRow &&
      prevHadCapStopIdentity
   );

   const workingState = rolledIdleDay
      ? {
           ...baseState,
           ...yptObs,
           yptDayBaselineDate: idleBaselineDate,
           yptDayBaselineSeconds: idleBaselineSeconds,
           sessionStartYptDate: null,
           sessionStartYptSeconds: 0,
           provisionalCreditSeconds: remainingProvisionalSeconds,
           provisionalCreditYptDate: remainingProvisionalYptDate,
           provisionalCreditLogDateKey: remainingProvisionalLogDateKey,
           logDateKey: currentLogDateKey,
           dayNumber: currentDayNumber,
           durationSeconds: 0,
           activeSessionStartedAtMs: null,
           hasPersistedRow: false,
           isOverride: false,
           status: yptIsStudying ? baseState.status : "OFFLINE",
           capStoppedSessionStartMs: yptIsStudying
              ? baseState.capStoppedSessionStartMs
              : null,
        }
      : {
           ...baseState,
           ...yptObs,
           yptDayBaselineDate: idleBaselineDate,
           yptDayBaselineSeconds: idleBaselineSeconds,
           provisionalCreditSeconds: remainingProvisionalSeconds,
           provisionalCreditYptDate: remainingProvisionalYptDate,
           provisionalCreditLogDateKey: remainingProvisionalLogDateKey,
        };

   const hasCapStopIdentity =
      workingState.status === "CAP_STOPPED" ||
      workingState.capStoppedSessionStartMs != null;

   if (yptActive) {
      const hasExplicitSessionStart =
         member?.sessionStartMs != null &&
         Number.isFinite(Number(member.sessionStartMs)) &&
         Number(member.sessionStartMs) > 0;
      const incomingStartMs = resolveIncomingSessionStartMs(member, nowMs);

      // Guard: do not re-open a session whose YPT dl.ss was already cap-stopped,
      // and do not break the CAP_STOPPED lock using a synthetic nowMs fallback when
      // YPT omits sessionStartMs while still active.
      if (
         hasCapStopIdentity &&
         (!hasExplicitSessionStart ||
            (workingState.capStoppedSessionStartMs &&
               isSameSessionStart(
                  incomingStartMs,
                  workingState.capStoppedSessionStartMs
               )))
      ) {
         return { action: "NOOP", writes: [], nextCache: workingState };
      }

      const startElapsedMs = Math.max(0, nowMs - incomingStartMs);
      const isResumingCreditedSession = Boolean(
         workingState.creditedThroughAtMs != null &&
         workingState.lastSessionStartMs != null &&
         isSameSessionStart(incomingStartMs, workingState.lastSessionStartMs)
      );
      const effectiveActiveStartMs = isResumingCreditedSession
         ? Math.max(incomingStartMs, workingState.creditedThroughAtMs)
         : incomingStartMs;
      const baseSeconds = canApplyIdleYptDelta
         ? clampDailyStudySeconds(
              workingState.durationSeconds + billableIdleYptDelta,
              maxDailyStudySeconds
           )
         : workingState.durationSeconds;

      // Edge case: session was already over maxContinuousSessionSeconds when first observed.
      // Credit only the intersection of [effectiveActiveStartMs, incomingStartMs + maxContinuousMs) with
      // the current challenge day [currentDayStartMs, currentDayEndMs), while keeping incomingStartMs
      // as the identity/cap-lock anchor.
      if (maxContinuousMs > 0 && startElapsedMs >= maxContinuousMs) {
         const currentDayStartMs =
            challengeStartMs + (currentDayNumber - 1) * DAY_MS;
         const currentDayEndMs = challengeStartMs + currentDayNumber * DAY_MS;
         const cappedEndMs = incomingStartMs + maxContinuousMs;
         const clippedStartMs = Math.max(
            effectiveActiveStartMs,
            currentDayStartMs
         );
         const clippedEndMs = Math.min(cappedEndMs, currentDayEndMs);
         const creditedCapSeconds = Math.floor(
            Math.max(0, clippedEndMs - clippedStartMs) / 1000
         );
         const finalSeconds = clampDailyStudySeconds(
            baseSeconds + creditedCapSeconds,
            maxDailyStudySeconds
         );
         const nextCache = {
            ...workingState,
            sessionStartYptDate: null,
            sessionStartYptSeconds: 0,
            provisionalCreditSeconds: 0,
            provisionalCreditYptDate: null,
            provisionalCreditLogDateKey: null,
            durationSeconds: finalSeconds,
            activeSessionStartedAtMs: null,
            lastSessionStartMs: incomingStartMs,
            lastCapStoppedAtMs: nowMs,
            capStoppedSessionStartMs: incomingStartMs,
            creditedThroughAtMs: null,
            status: "CAP_STOPPED",
            hasPersistedRow: true,
            yptSubject,
         };

         return {
            action: "CAP_STOP",
            writes: [
               attachWatermark(
                  {
                     type: "UPSERT",
                     participantId,
                     logDate: currentLogDate,
                     dayNumber: currentDayNumber,
                     durationSeconds: finalSeconds,
                     activeSessionStartedAt: null,
                     lastSessionStartAt: new Date(incomingStartMs),
                     lastCapStoppedAt: now,
                     capStoppedSessionStartAt: new Date(incomingStartMs),
                     creditedThroughAt: null,
                     status: "CAP_STOPPED",
                     yptSubject,
                  },
                  nextCache
               ),
            ],
            nextCache,
         };
      }

      // Normal START: write activeSessionStartedAt once (resuming from creditedThroughAtMs if disable-closed)
      const nextCache = {
         ...workingState,
         sessionStartYptDate: yptStudyDate,
         sessionStartYptSeconds: yptTodaySeconds,
         durationSeconds: baseSeconds,
         activeSessionStartedAtMs: effectiveActiveStartMs,
         lastSessionStartMs: incomingStartMs,
         capStoppedSessionStartMs: null,
         creditedThroughAtMs: null,
         status: "STUDYING",
         hasPersistedRow: true,
         yptSubject,
      };

      return {
         action: "START",
         writes: [
            attachWatermark(
               {
                  type: "UPSERT",
                  participantId,
                  logDate: currentLogDate,
                  dayNumber: currentDayNumber,
                  durationSeconds: baseSeconds,
                  activeSessionStartedAt: new Date(effectiveActiveStartMs),
                  lastSessionStartAt: new Date(incomingStartMs),
                  lastCapStoppedAt: workingState.lastCapStoppedAtMs
                     ? new Date(workingState.lastCapStoppedAtMs)
                     : null,
                  capStoppedSessionStartAt: null,
                  creditedThroughAt: null,
                  status: "STUDYING",
                  yptSubject,
               },
               nextCache
            ),
         ],
         nextCache,
      };
   }

   // Member is idle (OFFLINE or PAUSED)
   const desiredStatus = deriveIdleStatus(member);
   const capUnlockWrite = needsPersistedCapUnlockOnPrevRow
      ? attachWatermark(
           {
              type: "UPSERT",
              participantId,
              logDate: toUtcDateFromKey(baseState.logDateKey),
              dayNumber: baseState.dayNumber,
              durationSeconds: baseState.durationSeconds,
              activeSessionStartedAt: null,
              lastSessionStartAt: baseState.lastSessionStartMs
                 ? new Date(baseState.lastSessionStartMs)
                 : null,
              lastCapStoppedAt: baseState.lastCapStoppedAtMs
                 ? new Date(baseState.lastCapStoppedAtMs)
                 : null,
              capStoppedSessionStartAt: null,
              status: "OFFLINE",
              yptSubject: null,
           },
           workingState
        )
      : null;

   // Transition CAP_STOPPED -> OFFLINE once YPT itself stops studying
   if (hasCapStopIdentity && !yptIsStudying) {
      const nextCache = {
         ...workingState,
         sessionStartYptDate: null,
         sessionStartYptSeconds: 0,
         status: "OFFLINE",
         capStoppedSessionStartMs: null,
         yptSubject: null,
      };
      if (!workingState.hasPersistedRow) {
         return {
            action: "NOOP",
            writes: [],
            nextCache,
         };
      }
      return {
         action: "END",
         writes: [
            attachWatermark(
               {
                  type: "UPSERT",
                  participantId,
                  logDate: currentLogDate,
                  dayNumber: currentDayNumber,
                  durationSeconds: workingState.durationSeconds,
                  activeSessionStartedAt: null,
                  lastSessionStartAt: workingState.lastSessionStartMs
                     ? new Date(workingState.lastSessionStartMs)
                     : null,
                  lastCapStoppedAt: workingState.lastCapStoppedAtMs
                     ? new Date(workingState.lastCapStoppedAtMs)
                     : null,
                  capStoppedSessionStartAt: null,
                  status: "OFFLINE",
                  yptSubject: null,
               },
               nextCache
            ),
         ],
         nextCache,
      };
   }

   // Persist cap unlock on the previous day's row when rolling over OFFLINE without creating an empty new-day row.
   // If YPT reports on the capped session's own YPT date, advance the watermark without billing over-cap excess.
   const isCappedSessionYptDate = Boolean(
      yptStudyDate &&
      (yptStudyDate === baseState.lastYptStudyDate ||
         yptStudyDate === baseState.provisionalCreditYptDate)
   );
   if (capUnlockWrite && isCappedSessionYptDate) {
      const unlockBaselineSeconds = Math.max(
         idleBaselineSeconds,
         yptTodaySeconds
      );
      const unlockNextCache = {
         ...workingState,
         yptDayBaselineDate: yptStudyDate,
         yptDayBaselineSeconds: unlockBaselineSeconds,
         lastYptStudyDate: yptStudyDate,
         lastYptTodaySeconds: Math.max(
            baseState.lastYptTodaySeconds ?? 0,
            yptTodaySeconds
         ),
         provisionalCreditSeconds: 0,
         provisionalCreditYptDate: null,
         provisionalCreditLogDateKey: null,
      };
      return {
         action: "END",
         writes: [attachWatermark(capUnlockWrite, unlockNextCache)],
         nextCache: unlockNextCache,
      };
   }

   // Sync external study completion (e.g., short session completed between polls)
   if (
      !hasCapStopIdentity &&
      canApplyIdleYptDelta &&
      billableIdleYptDelta > 0
   ) {
      const nextDurationSeconds = clampDailyStudySeconds(
         workingState.durationSeconds + billableIdleYptDelta,
         maxDailyStudySeconds
      );
      const nextCache = {
         ...workingState,
         sessionStartYptDate: null,
         sessionStartYptSeconds: 0,
         durationSeconds: nextDurationSeconds,
         status: desiredStatus,
         hasPersistedRow: true,
         yptSubject: null,
      };
      const syncWrite = attachWatermark(
         {
            type: "UPSERT",
            participantId,
            logDate: currentLogDate,
            dayNumber: currentDayNumber,
            durationSeconds: nextDurationSeconds,
            activeSessionStartedAt: null,
            lastSessionStartAt: workingState.lastSessionStartMs
               ? new Date(workingState.lastSessionStartMs)
               : null,
            lastCapStoppedAt: workingState.lastCapStoppedAtMs
               ? new Date(workingState.lastCapStoppedAtMs)
               : null,
            capStoppedSessionStartAt: null,
            status: desiredStatus,
            yptSubject: null,
         },
         nextCache
      );
      const writes = capUnlockWrite
         ? [attachWatermark(capUnlockWrite, nextCache), syncWrite]
         : [syncWrite];
      return {
         action: "SYNC_EXTERNAL",
         atomicTransaction: writes.length > 1,
         writes,
         nextCache,
      };
   }

   // Persist cap unlock on the previous day's row when rolling over OFFLINE without creating an empty new-day row
   if (capUnlockWrite) {
      return {
         action: "END",
         writes: [capUnlockWrite],
         nextCache: workingState,
      };
   }

   // Idle member with an existing DB row whose status changed (e.g. PAUSED -> OFFLINE)
   // Fix B: Never overwrite CAP_STOPPED with PAUSED while waiting for the capped session to finish.
   if (
      workingState.hasPersistedRow &&
      !hasCapStopIdentity &&
      workingState.status !== desiredStatus
   ) {
      const nextCache = {
         ...workingState,
         status: desiredStatus,
      };
      return {
         action: "STATUS_CHANGE",
         writes: [
            {
               type: "UPDATE_STATUS_ONLY",
               participantId,
               logDate: currentLogDate,
               dayNumber: currentDayNumber,
               status: desiredStatus,
            },
         ],
         nextCache,
      };
   }

   // Steady idle / unpersisted 0s offline user -> 0 DB writes!
   return {
      action: "NOOP",
      writes: [],
      nextCache: workingState,
   };
}

/**
 * Forces closure of any open DailyStudyLogV2 session when a challenge ends/locks.
 * Credits elapsed time up to clamp(challenge.endAt, activeSessionStartedAt + maxContinuous).
 */
export function buildChallengeLockFlushWrite({
   openLog,
   challenge,
   limits = {},
}) {
   const challengeStartMs = new Date(challenge.startAt).getTime();
   const endMs = new Date(challenge.endAt).getTime();
   const startMs = new Date(openLog.activeSessionStartedAt).getTime();
   const continuousAnchorMs = openLog.lastSessionStartAt
      ? new Date(openLog.lastSessionStartAt).getTime()
      : startMs;

   const maxDailyStudySeconds = clampDailyStudySeconds(
      limits.maxDailyStudySeconds ?? MAX_DAILY_STUDY_SECONDS,
      24 * 3600
   );
   const maxContinuousSessionSeconds = Math.max(
      0,
      Math.floor(
         Number(
            limits.maxContinuousSessionSeconds ?? MAX_CONTINUOUS_SESSION_SECONDS
         )
      )
   );
   const maxContinuousMs = maxContinuousSessionSeconds * 1000;

   const effectiveEndMs =
      maxContinuousMs > 0
         ? Math.min(endMs, continuousAnchorMs + maxContinuousMs)
         : endMs;

   const openDayNumber =
      openLog.dayNumber ??
      computeChallengeDayNumber(openLog.logDate, challenge.startAt);
   const openDayBoundaryMs = challengeStartMs + openDayNumber * DAY_MS;

   const hitCap =
      maxContinuousMs > 0 && endMs >= continuousAnchorMs + maxContinuousMs;

   if (effectiveEndMs <= openDayBoundaryMs) {
      const addedSeconds = Math.floor(
         Math.max(0, effectiveEndMs - startMs) / 1000
      );
      const finalDurationSeconds = clampDailyStudySeconds(
         (openLog.durationSeconds || 0) + addedSeconds,
         maxDailyStudySeconds
      );

      return {
         id: openLog.id,
         participantId: openLog.participantId,
         logDate: openLog.logDate,
         dayNumber: openDayNumber,
         durationSeconds: finalDurationSeconds,
         activeSessionStartedAt: null,
         lastCapStoppedAt: hitCap
            ? new Date(effectiveEndMs)
            : (openLog.lastCapStoppedAt ?? null),
         capStoppedSessionStartAt: hitCap ? new Date(continuousAnchorMs) : null,
         status: hitCap ? "CAP_STOPPED" : "OFFLINE",
         overflowWrites: [],
      };
   }

   // Open session crossed one or more challenge day boundaries before challenge.endAt.
   const primaryEndMs = openDayBoundaryMs;
   const primaryAddedSeconds = Math.floor(
      Math.max(0, primaryEndMs - startMs) / 1000
   );
   const primaryFinalSeconds = clampDailyStudySeconds(
      (openLog.durationSeconds || 0) + primaryAddedSeconds,
      maxDailyStudySeconds
   );

   const overflowWrites = [];
   let cursorStartMs = Math.max(openDayBoundaryMs, startMs);
   let cursorDayNumber = openDayNumber + 1;
   while (cursorStartMs < effectiveEndMs) {
      const nextBoundaryMs = challengeStartMs + cursorDayNumber * DAY_MS;
      const segEndMs = Math.min(effectiveEndMs, nextBoundaryMs);
      const isFinalSegment = segEndMs >= effectiveEndMs;
      const segSeconds = Math.floor(
         Math.max(0, segEndMs - cursorStartMs) / 1000
      );

      if (segSeconds > 0 || isFinalSegment) {
         overflowWrites.push({
            participantId: openLog.participantId,
            logDate: resolveDayLogDate(challenge.startAt, cursorDayNumber),
            dayNumber: cursorDayNumber,
            addedSeconds: clampDailyStudySeconds(
               segSeconds,
               maxDailyStudySeconds
            ),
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
      durationSeconds: primaryFinalSeconds,
      activeSessionStartedAt: null,
      lastCapStoppedAt: openLog.lastCapStoppedAt ?? null,
      capStoppedSessionStartAt: null,
      status: "OFFLINE",
      overflowWrites,
   };
}

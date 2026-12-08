export const MAX_COUNTED_DAILY_STUDY_SECONDS = 14 * 60 * 60; // 50400
export const MAX_DAILY_STUDY_SECONDS = 20 * 60 * 60; // 72000

export function clampDailyStudySeconds(
   seconds,
   maxSeconds = MAX_DAILY_STUDY_SECONDS
) {
   const cap = Math.max(0, Math.floor(Number(maxSeconds) || 0));
   const n = Math.floor(Number(seconds) || 0);
   if (n <= 0) return 0;
   return Math.min(n, cap);
}

export function capCountedDailyStudySeconds(
   seconds,
   maxCountedSeconds = MAX_COUNTED_DAILY_STUDY_SECONDS
) {
   return clampDailyStudySeconds(seconds, maxCountedSeconds);
}

export function capChallengeTargetSeconds(
   totalSeconds,
   targetSeconds,
   capAtTarget = true
) {
   const total = Math.max(0, Math.floor(Number(totalSeconds) || 0));
   const target = Math.max(0, Math.floor(Number(targetSeconds) || 0));
   if (!capAtTarget || target <= 0) {
      return total;
   }
   return Math.min(total, target);
}

export const MAX_CONTINUOUS_SESSION_SECONDS = 4 * 60 * 60; // 14400
export const MAX_CONTINUOUS_SESSION_MS = MAX_CONTINUOUS_SESSION_SECONDS * 1000;

export function clampContinuousSessionMs(
   elapsedMs,
   maxSessionMs = MAX_CONTINUOUS_SESSION_MS
) {
   const cap = Math.max(0, Math.floor(Number(maxSessionMs) || 0));
   const n = Math.floor(Number(elapsedMs) || 0);
   return n <= 0 ? 0 : Math.min(n, cap);
}

export function cappedLiveStudyMs(
   recordedStudyMs,
   sessionElapsedMs,
   maxSessionMs = MAX_CONTINUOUS_SESSION_MS
) {
   const base = Math.max(0, Math.floor(Number(recordedStudyMs) || 0));
   return base + clampContinuousSessionMs(sessionElapsedMs, maxSessionMs);
}

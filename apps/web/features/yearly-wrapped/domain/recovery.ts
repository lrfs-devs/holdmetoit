import { calculateRemainingDeficit } from "@/features/leaderboard/domain/deficit";
import {
   capChallengeTargetSeconds,
   capDailyStudySeconds,
} from "@/features/study-logs/domain/duration";
import {
   getChallengeDayDateKey,
   calculateChallengeTotalDays,
} from "@/features/study-logs/domain/challenge-day";
import type { EventInput, ParticipantInput, Recovery } from "./annual.types";
import { byKey, instant } from "./edition";

export type Performance = {
   key: string;
   start: string;
   end: string;
   finish: number;
   rules: string;
   eligibleDays: number;
   seconds: number;
   recovery: Recovery | null;
};

// Only fully evidenced, active participants reach this step. A missing log is zero
// credited seconds, while a recorded leave removes the day from the pace denominator.
export function performanceFor(
   event: EventInput,
   p: ParticipantInput,
   seconds: number
): Performance | null {
   if (
      event.lockedDailyCap == null ||
      event.capAtTarget == null ||
      p.targetSeconds === null ||
      instant(p.enrolledAt) > instant(event.startAt)
   )
      return null;
   const count = calculateChallengeTotalDays(event.startAt, event.endAt);
   const logs = new Map(p.logs.map((log) => [log.date, log]));
   const dates = Array.from({ length: count }, (_, i) =>
      getChallengeDayDateKey(event.startAt, i + 1)
   );
   const eligible = dates.filter((date) => !logs.get(date)?.isLeave);
   if (
      !eligible.length ||
      p.logs.some((l) => l.date < dates[0] || l.date > dates[count - 1])
   )
      return null;
   const target = p.targetSeconds;
   const points: Recovery["points"] = [];
   let credit = 0,
      gapSeconds = 0,
      gapDate = "";
   for (const [i, date] of eligible.entries()) {
      const daily = capDailyStudySeconds(
         Math.max(0, logs.get(date)?.seconds ?? 0),
         event.lockedDailyCap
      );
      credit = capChallengeTargetSeconds(
         credit + daily,
         target,
         event.capAtTarget
      );
      const paceSeconds = Math.floor((target * (i + 1)) / eligible.length);
      points.push({ date, paceSeconds, creditedSeconds: credit });
      const gap = calculateRemainingDeficit(paceSeconds, credit);
      if (i + 1 < eligible.length && gap > gapSeconds) {
         gapSeconds = gap;
         gapDate = date;
      }
   }
   if (credit !== seconds) return null;
   return {
      key: event.key,
      start: dates[0],
      end: dates[count - 1],
      finish: instant(event.endAt),
      rules: [event.format, event.lockedDailyCap, event.capAtTarget].join("/"),
      eligibleDays: eligible.length,
      seconds,
      recovery:
         target > 0 && credit >= target && gapSeconds > 0
            ? {
                 challengeKey: event.key,
                 gapDate,
                 gapSeconds,
                 targetSeconds: target,
                 points,
              }
            : null,
   };
}

export function recoveryHighlights(events: Performance[]) {
   const recovered = events
      .filter((e) => e.recovery !== null)
      .sort(
         (a, b) =>
            b.recovery!.gapSeconds - a.recovery!.gapSeconds ||
            a.finish - b.finish ||
            byKey(a.key, b.key)
      );
   return {
      recoveryCount: recovered.length,
      bestRecovery: recovered[0]?.recovery ?? null,
   };
}

function dailyAverage(events: Performance[]) {
   return Math.floor(
      events.reduce((n, e) => n + e.seconds, 0) /
         events.reduce((n, e) => n + e.eligibleDays, 0)
   );
}

export function growth(events: Performance[]) {
   const groups = new Map<string, Performance[]>();
   for (const e of events) {
      const group = groups.get(e.rules) ?? [];
      group.push(e);
      groups.set(e.rules, group);
   }
   // Pick the earliest finishing three and latest starting three in the same
   // scoring regime. Choose the most recent comparable group before seeing gains.
   const candidates = [];
   for (const group of groups.values()) {
      if (group.length < 6) continue;
      const first: Performance[] = [],
         latest: Performance[] = [];
      for (const e of group.sort(
         (a, b) => byKey(a.end, b.end) || byKey(a.key, b.key)
      )) {
         if (!first.length || first[first.length - 1].end < e.start)
            first.push(e);
         if (first.length === 3) break;
      }
      if (first.length < 3) continue;
      for (const e of group.sort(
         (a, b) => byKey(b.start, a.start) || byKey(a.key, b.key)
      )) {
         if (
            e.start > first[2].end &&
            (!latest.length || e.end < latest[latest.length - 1].start)
         )
            latest.push(e);
         if (latest.length === 3) break;
      }
      if (latest.length === 3) candidates.push({ first, latest });
   }
   const pair = candidates.sort(
      (a, b) =>
         b.latest[0].finish - a.latest[0].finish ||
         byKey(a.latest[0].key, b.latest[0].key)
   )[0];
   if (!pair) return null;
   const firstDailySeconds = dailyAverage(pair.first),
      latestDailySeconds = dailyAverage(pair.latest);
   return firstDailySeconds > 0 && latestDailySeconds > firstDailySeconds
      ? { firstDailySeconds, latestDailySeconds }
      : null;
}

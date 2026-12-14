import { bestSevenDays } from "./best-week";
import { isStudyLogBeforeWithdrawal } from "@/features/challenges/domain/withdrawal";
import { sumLoggedSeconds } from "@/features/leaderboard/domain/catch-up-presentation";
import { calculateStudyStreaks } from "@/features/participant-stats/domain/global-profile";
import {
   capChallengeTargetSeconds,
   capDailyStudySeconds,
} from "@/features/study-logs/domain/duration";
import {
   calculateChallengeTotalDays,
   getChallengeDayDateKey,
} from "@/features/study-logs/domain/challenge-day";
import type {
   AnnualReport,
   ChallengeFact,
   Day,
   EditionConfig,
   EventInput,
   MemberFactsV1,
   ParticipantInput,
} from "./annual.types";
import {
   assertDay,
   assertEdition,
   byKey,
   CUTOFF_EXCLUSIVE,
   instant,
   utcDay,
   requireInteger,
   START_INCLUSIVE,
} from "./edition";
import {
   growth,
   performanceFor,
   recoveryHighlights,
   type Performance,
} from "./recovery";
import { rankedPartners, teamHighlights } from "./team-highlights";
import { communityFacts } from "./community-facts";

const cutoff = Date.parse(CUTOFF_EXCLUSIVE);

function eligibleParticipant(config: EditionConfig, p: ParticipantInput) {
   if (p.targetSeconds !== null) requireInteger(p.targetSeconds, 0, 2147483647);
   if (p.tasksAtLock) {
      requireInteger(p.tasksAtLock.total);
      requireInteger(p.tasksAtLock.done, 0, p.tasksAtLock.total);
   }
   if (p.isWithdrawn && (!p.withdrawalAt || instant(p.withdrawalAt) >= cutoff))
      throw new Error("Unverified withdrawal");
   const dates = new Set<string>();
   const logs = p.logs.filter((l) => {
      assertDay(l.date);
      requireInteger(l.seconds, Number.MIN_SAFE_INTEGER);
      if (
         l.date < config.coverageStart ||
         l.date > config.through ||
         instant(l.createdAt) >= cutoff
      )
         return false;
      // An in-place edit destroys the original value. Dropping it would undercount.
      if (instant(l.updatedAt) >= cutoff)
         throw new Error("Post-cutoff edit requires the original snapshot");
      if (dates.has(l.date))
         throw new Error("Expected one final log per participant and date");
      dates.add(l.date);
      return !p.isWithdrawn || isStudyLogBeforeWithdrawal(l, p.withdrawalAt);
   });
   return { ...p, logs };
}

function eligibleLock(
   config: EditionConfig,
   event: EventInput,
   start: string,
   end: string
) {
   const { lockedAt } = event;
   if (
      !lockedAt ||
      instant(lockedAt) >= cutoff ||
      instant(lockedAt) < instant(event.endAt) ||
      instant(event.startAt) < Date.parse(START_INCLUSIVE) ||
      start < config.coverageStart ||
      end > config.through
   )
      return null;
   return instant(lockedAt);
}

function lockScores(event: EventInput, lockedAt: number | null) {
   const { lockedDailyCap, capAtTarget } = event;
   if (
      lockedAt === null ||
      lockedDailyCap == null ||
      typeof capAtTarget !== "boolean"
   )
      return null;
   requireInteger(lockedDailyCap, 1, 86400);
   const scores = new Map<string, number>();
   for (const p of event.participants) {
      if (
         instant(p.enrolledAt) > lockedAt ||
         p.logs.some(
            (l) =>
               (l.isLeave && l.seconds > 0) || instant(l.updatedAt) > lockedAt
         )
      )
         return null;
      if (capAtTarget && p.targetSeconds === null) continue;
      const credited = p.logs
         .filter((l) => !l.isLeave && l.seconds > 0)
         .map((l) => ({ durationSeconds: l.seconds }));
      scores.set(
         p.memberRef,
         capChallengeTargetSeconds(
            sumLoggedSeconds(credited, lockedDailyCap),
            p.targetSeconds ?? 0,
            capAtTarget
         )
      );
   }
   return scores;
}

function newMember(first: string) {
   return {
      first,
      recorded: new Map<string, Day>(),
      events: [] as ChallengeFact[],
      shared: new Map<string, Set<string>>(),
      performances: [] as Performance[],
      unpardonedCount: null as number | null,
   };
}
type Member = ReturnType<typeof newMember>;

function recordEffort(
   member: Member,
   p: ParticipantInput,
   config: EditionConfig
) {
   let studied = false;
   for (const log of p.logs) {
      if (log.date < member.first) member.first = log.date;
      const seconds = log.isLeave
         ? 0
         : capDailyStudySeconds(
              Math.max(0, log.seconds),
              config.dailyCapSeconds
           );
      const prior = member.recorded.get(log.date);
      if (seconds > 0) studied = true;
      if (seconds > (prior?.seconds ?? 0) || (!prior && log.isLeave)) {
         member.recorded.set(log.date, {
            date: log.date,
            state: seconds ? "credited" : "leave",
            seconds,
         });
      }
   }
   return studied;
}

function summarize(member: Member, config: EditionConfig): MemberFactsV1 {
   const days: Day[] = [];
   let totalSeconds = 0;
   let bestDay: Day | null = null;
   for (
      let ms = Date.parse(member.first);
      ms <= Date.parse(config.through);
      ms += 86400000
   ) {
      const date = new Date(ms).toISOString().slice(0, 10);
      const day = member.recorded.get(date) ?? {
         date,
         state: "no-log",
         seconds: 0,
      };
      days.push(day);
      totalSeconds += day.seconds;
      if (day.seconds > (bestDay?.seconds ?? 0)) bestDay = day;
   }
   const streak = calculateStudyStreaks(
      days.filter((d) => d.seconds > 0).map((d) => d.date),
      new Date(config.through)
   );
   const events = member.events.sort(
      (a, b) => byKey(a.start, b.start) || byKey(a.key, b.key)
   );
   const verified = events.flatMap((e) => (e.tasks ? [e.tasks] : []));
   return {
      days,
      totalSeconds,
      activeDays: streak.totalActiveStudyDays,
      longestRun: streak.longestStreak,
      bestDay,
      bestWeek: bestSevenDays(days),
      events,
      targetsMet: events.filter((e) => e.targetMet).length,
      verifiedTasksDone: verified.length
         ? verified.reduce((n, t) => requireInteger(n + t.done), 0)
         : null,
      ...recoveryHighlights(member.performances),
      partners: rankedPartners(member.shared),
      unpardonedCount: member.unpardonedCount,
      growth: growth(member.performances),
   };
}

// Each batch contains whole challenges. Keep the same member accumulator across pages.
export function annualCollector(config: EditionConfig) {
   assertEdition(config);
   const members = new Map<string, Member>();
   const seen = new Set<string>();
   function add(input: EventInput) {
      if (input.isDeleted) return;
      if (!input.key || seen.has(input.key))
         throw new Error("Expected distinct challenges");
      seen.add(input.key);
      if (instant(input.endAt) <= instant(input.startAt))
         throw new Error("Invalid challenge interval");
      const start = getChallengeDayDateKey(input.startAt, 1);
      const end = getChallengeDayDateKey(
         input.startAt,
         calculateChallengeTotalDays(input.startAt, input.endAt)
      );
      const participants = input.participants
         .filter((p) => {
            if (instant(p.enrolledAt) < cutoff) return true;
            if (
               p.logs.some(
                  (l) =>
                     l.date >= config.coverageStart &&
                     l.date <= config.through &&
                     instant(l.createdAt) < cutoff
               )
            )
               throw new Error("Post-cutoff enrollment retains earlier logs");
            return false;
         })
         .map((p) => eligibleParticipant(config, p));
      if (
         new Set(participants.map((p) => p.memberRef)).size !==
         participants.length
      )
         throw new Error("Duplicate participant");
      const event = { ...input, participants };
      const lockedAt = eligibleLock(config, event, start, end);
      // An explicit off-window log may still have contributed to the official lock.
      const omittedCredit = input.participants.some((p) =>
         p.logs.some(
            (l) =>
               l.seconds > 0 &&
               (l.date < config.coverageStart || l.date > config.through) &&
               instant(l.createdAt) < cutoff &&
               (!p.isWithdrawn || isStudyLogBeforeWithdrawal(l, p.withdrawalAt))
         )
      );
      const scores = omittedCredit ? null : lockScores(event, lockedAt);
      const highlights = scores ? teamHighlights(event, scores) : null;
      for (const p of participants) {
         const joined = utcDay(p.enrolledAt);
         if (
            joined < config.coverageStart &&
            !p.logs.length &&
            (end < config.coverageStart ||
               start > config.through ||
               (p.withdrawalAt &&
                  utcDay(p.withdrawalAt) < config.coverageStart))
         )
            continue;
         const first =
            joined < config.coverageStart ? config.coverageStart : joined;
         const member = members.get(p.memberRef) ?? newMember(first);
         members.set(p.memberRef, member);
         if (first < member.first) member.first = first;
         const studied = recordEffort(member, p, config);
         const fact: ChallengeFact = {
            key: event.key,
            title: event.title,
            start,
            end,
            studied,
            targetMet: null,
            // Verified weekly tasks do not depend on competitive scoring evidence.
            tasks:
               !p.isWithdrawn &&
               lockedAt !== null &&
               instant(p.enrolledAt) <= lockedAt
                  ? p.tasksAtLock
                  : null,
            team: null,
            result: p.isWithdrawn
               ? "withdrawn"
               : !event.lockedAt || instant(event.lockedAt) >= cutoff
                 ? "open"
                 : scores
                   ? "locked"
                   : "unknown",
         };
         member.events.push(fact);
         if (!scores || !highlights || p.isWithdrawn) continue;
         const seconds = scores.get(p.memberRef);
         fact.targetMet =
            p.targetSeconds !== null &&
            p.targetSeconds > 0 &&
            seconds !== undefined
               ? seconds >= p.targetSeconds
               : null;
         const { team, partners } = highlights(p);
         fact.team = team;
         for (const id of partners) {
            const shared = member.shared.get(id) ?? new Set<string>();
            shared.add(event.key);
            member.shared.set(id, shared);
         }
         const punished = !p.excused && p.punishment && !p.punishment.pardoned;
         member.unpardonedCount =
            (member.unpardonedCount ?? 0) + (punished ? 1 : 0);
         if (seconds === undefined) continue;
         const performance = performanceFor(event, p, seconds);
         if (performance) member.performances.push(performance);
      }
   }
   function finish(): AnnualReport {
      const sorted = new Map(
         Array.from(members.keys())
            .sort()
            .map((key) => [key, summarize(members.get(key)!, config)])
      );
      return { members: sorted, community: communityFacts(sorted) };
   }
   return { add, finish };
}

export function buildAnnualReport(config: EditionConfig, events: EventInput[]) {
   const collector = annualCollector(config);
   events.forEach(collector.add);
   return collector.finish();
}

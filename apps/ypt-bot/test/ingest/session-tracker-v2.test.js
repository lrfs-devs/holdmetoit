import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
   buildChallengeLockFlushWrite,
   evaluateV2MemberTransition,
} from "../../src/ingest/session-tracker-v2.js";

const challenge = {
   id: "chal-1",
   startAt: new Date("2026-10-05T00:00:00.000Z"),
   endAt: new Date("2026-10-12T00:00:00.000Z"),
};

const defaultLimits = {
   maxDailyStudySeconds: 20 * 3600,
   maxContinuousSessionSeconds: 4 * 3600,
};

describe("evaluateV2MemberTransition", () => {
   it("returns NOOP with 0 DB writes for an idle offline user with 0s", () => {
      const res = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T10:00:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(res.action, "NOOP");
      assert.equal(res.writes.length, 0);
      assert.equal(res.nextCache.status, "OFFLINE");
   });

   it("writes activeSessionStartedAt once on START and emits NOOP on steady studying ticks", () => {
      const startTime = new Date("2026-10-05T10:00:00.000Z");
      const startRes = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: startTime.getTime(),
            todayStudyMs: 1800 * 1000,
            studyDate: "2026-10-05",
            currentSubject: "Algorithms",
         },
         nowUtc: new Date("2026-10-05T10:00:30.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(startRes.action, "START");
      assert.equal(startRes.writes.length, 1);
      assert.equal(startRes.writes[0].dayNumber, 1);
      assert.equal(startRes.writes[0].durationSeconds, 1800);
      assert.equal(
         startRes.writes[0].activeSessionStartedAt.toISOString(),
         "2026-10-05T10:00:00.000Z"
      );
      assert.equal(startRes.writes[0].status, "STUDYING");

      // 30 minutes later, still studying same session -> NOOP (0 DB writes)
      const steadyRes = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: startTime.getTime(),
            todayStudyMs: 1800 * 1000,
            studyDate: "2026-10-05",
            currentSubject: "Algorithms",
         },
         nowUtc: new Date("2026-10-05T10:30:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(steadyRes.action, "NOOP");
      assert.equal(steadyRes.writes.length, 0);
   });

   it("flushes elapsed seconds on END and reconciles with YPT sm", () => {
      const t0 = new Date("2026-10-05T10:00:00.000Z");
      const startRes = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T10:00:10.000Z"),
         challenge,
         limits: defaultLimits,
      });

      const endRes = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 3600 * 1000, // 1h flushed by YPT
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T11:00:05.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(endRes.action, "END");
      assert.equal(endRes.writes.length, 1);
      assert.equal(endRes.writes[0].durationSeconds, 3600);
      assert.equal(endRes.writes[0].activeSessionStartedAt, null);
      assert.equal(endRes.writes[0].status, "OFFLINE");
   });

   it("uses wall-clock fallback on END when YPT sm has not flushed yet, and never uses wall-clock as floor over smaller flushed sm", () => {
      const t0 = new Date("2026-10-05T10:00:00.000Z");
      const startRes = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T10:00:10.000Z"),
         challenge,
         limits: defaultLimits,
      });

      // Case A: YPT flushed smaller 25m (1500s) even though wall-clock poll is 35m later (2100s)
      const smallerFlushedEnd = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 1500 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T10:35:00.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(smallerFlushedEnd.writes[0].durationSeconds, 1500);

      // Case B: YPT hasn't flushed sm (0s) -> falls back to wall-clock (3605s)
      const unFlushedEnd = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T11:00:05.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(unFlushedEnd.writes[0].durationSeconds, 3605);
   });

   it("closes via END instead of forcing 4h CAP_STOP when YPT already stopped with flushed same-day sm", () => {
      const t0 = new Date("2026-10-05T08:00:00.000Z");
      const startRes = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T08:00:20.000Z"),
         challenge,
         limits: defaultLimits,
      });

      // Bot wakes up 5h later, but YPT says user stopped after 1h (3600s)
      const stoppedRes = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 3600 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T13:00:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(stoppedRes.action, "END");
      assert.equal(stoppedRes.writes[0].durationSeconds, 3600);
      assert.equal(stoppedRes.writes[0].status, "OFFLINE");
   });

   it("stops the log automatically when maxContinuousSessionSeconds is exceeded and ignores same stale session", () => {
      const t0 = new Date("2026-10-05T08:00:00.000Z");
      const startRes = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T08:00:30.000Z"),
         challenge,
         limits: defaultLimits,
      });

      // At 4h 01m -> continuous limit (4h = 14400s) exceeded -> CAP_STOP
      const capRes = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T12:01:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(capRes.action, "CAP_STOP");
      assert.equal(capRes.writes.length, 1);
      assert.equal(capRes.writes[0].durationSeconds, 14400);
      assert.equal(capRes.writes[0].activeSessionStartedAt, null);
      assert.equal(capRes.writes[0].status, "CAP_STOPPED");
      assert.ok(capRes.writes[0].lastCapStoppedAt instanceof Date);

      // Next tick: YPT STILL reports isStudying=true with same t0 -> stays NOOP
      const staleRes = evaluateV2MemberTransition({
         cached: capRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T13:00:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(staleRes.action, "NOOP");
      assert.equal(staleRes.writes.length, 0);

      // When user finally stops YPT (which reports 5h sm), durationSeconds remains capped at 4h (14400s)
      const offRes = evaluateV2MemberTransition({
         cached: staleRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 5 * 3600 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T13:05:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(offRes.action, "END");
      assert.equal(offRes.writes.length, 1);
      assert.equal(offRes.writes[0].durationSeconds, 14400);
      assert.equal(offRes.writes[0].status, "OFFLINE");

      // Starting a brand-new session afterwards works cleanly
      const t1 = new Date("2026-10-05T14:00:00.000Z");
      const restartRes = evaluateV2MemberTransition({
         cached: offRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t1.getTime(),
            todayStudyMs: 5 * 3600 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T14:00:20.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(restartRes.action, "START");
      assert.equal(restartRes.writes[0].status, "STUDYING");
      assert.equal(
         restartRes.writes[0].activeSessionStartedAt.toISOString(),
         "2026-10-05T14:00:00.000Z"
      );
   });

   it("splits active session atomically across challenge day rollover", () => {
      const startRes = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: new Date("2026-10-05T23:00:00.000Z").getTime(),
            todayStudyMs: 3600 * 1000, // 1h earlier on Day 1
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T23:00:30.000Z"),
         challenge,
         limits: defaultLimits,
      });

      // Crosses into Day 2 (2026-10-06T00:00:00Z)
      const rolloverRes = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: new Date("2026-10-05T23:00:00.000Z").getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T00:00:15.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(rolloverRes.action, "DAY_ROLLOVER");
      assert.equal(rolloverRes.atomicTransaction, true);
      assert.equal(rolloverRes.writes.length, 2);

      // Day 1 finalized: 3600s prior + 3600s [23:00, 00:00) = 7200s
      assert.equal(rolloverRes.writes[0].dayNumber, 1);
      assert.equal(rolloverRes.writes[0].durationSeconds, 7200);
      assert.equal(rolloverRes.writes[0].activeSessionStartedAt, null);
      assert.equal(rolloverRes.writes[0].status, "OFFLINE");

      // Day 2 opened anchored at exact boundary 2026-10-06T00:00:00.000Z
      assert.equal(rolloverRes.writes[1].dayNumber, 2);
      assert.equal(rolloverRes.writes[1].durationSeconds, 0);
      assert.equal(
         rolloverRes.writes[1].activeSessionStartedAt.toISOString(),
         "2026-10-06T00:00:00.000Z"
      );
      assert.equal(rolloverRes.writes[1].status, "STUDYING");
   });

   it("handles PAUSE as a segment close and prevents paused gap billing", () => {
      const t0 = new Date("2026-10-05T10:00:00.000Z");
      const startRes = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T10:00:10.000Z"),
         challenge,
         limits: defaultLimits,
      });

      const pauseRes = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: true,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 1800 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T10:30:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(pauseRes.action, "PAUSE");
      assert.equal(pauseRes.writes[0].durationSeconds, 1800);
      assert.equal(pauseRes.writes[0].activeSessionStartedAt, null);
      assert.equal(pauseRes.writes[0].status, "PAUSED");

      // Remaining paused for 45 minutes -> NOOP (0 writes, 0 time added)
      const stillPausedRes = evaluateV2MemberTransition({
         cached: pauseRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: true,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 1800 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T11:15:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(stillPausedRes.action, "NOOP");
      assert.equal(stillPausedRes.writes.length, 0);
      assert.equal(stillPausedRes.nextCache.durationSeconds, 1800);
   });

   it("respects Law L5 isOverride rows without altering durationSeconds", () => {
      const res = evaluateV2MemberTransition({
         cached: {
            participantId: "p1",
            userId: "u1",
            challengeId: challenge.id,
            logDateKey: "2026-10-05",
            dayNumber: 1,
            durationSeconds: 9999,
            activeSessionStartedAtMs: null,
            lastSessionStartMs: null,
            lastCapStoppedAtMs: null,
            capStoppedSessionStartMs: null,
            status: "OFFLINE",
            isOverride: true,
            hasPersistedRow: true,
            yptSubject: null,
         },
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: new Date("2026-10-05T15:00:00.000Z").getTime(),
            todayStudyMs: 3600 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T15:00:30.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(res.action, "OVERRIDE_STATUS");
      assert.equal(res.writes.length, 1);
      assert.equal(res.writes[0].type, "UPDATE_STATUS_ONLY");
      assert.equal(res.writes[0].status, "STUDYING");
      assert.equal(res.nextCache.durationSeconds, 9999);
   });

   it("Fix 2A: CAP_STOP before boundary sets hasPersistedRow=false on new day and preserves new-day YPT hours", () => {
      // Session starts 08:00 on Day 1, hits 4h cap at 12:00 (before boundary), bot wakes up on Day 2
      const t0 = new Date("2026-10-05T08:00:00.000Z");
      const startRes = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T08:00:30.000Z"),
         challenge,
         limits: defaultLimits,
      });

      const capCrossRes = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T01:00:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(capCrossRes.action, "CAP_STOP");
      assert.equal(capCrossRes.writes.length, 1);
      assert.equal(capCrossRes.writes[0].dayNumber, 1);
      assert.equal(capCrossRes.writes[0].durationSeconds, 14400);
      assert.equal(capCrossRes.nextCache.dayNumber, 2);
      assert.equal(capCrossRes.nextCache.hasPersistedRow, false);
      assert.equal(capCrossRes.nextCache.lastCapStoppedAtMs, null);

      // When user later stops on Day 2, should NOT emit a bogus 0s row for Day 2
      const laterOff = evaluateV2MemberTransition({
         cached: capCrossRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 0,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T02:00:00.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(laterOff.action, "NOOP");
      assert.equal(laterOff.writes.length, 0);
   });

   it("Fix 2B: attributes CAP_STOP overflow to Day 2 (dayNumber + 1) instead of Day 3 after >24h downtime", () => {
      // Session starts Day 1 at 22:00Z, cap hits at Day 2 02:00Z (2h Day 1 + 2h Day 2), bot wakes on Day 3
      const t0 = new Date("2026-10-05T22:00:00.000Z");
      const startRes = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T22:00:10.000Z"),
         challenge,
         limits: defaultLimits,
      });

      const multiDayRes = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-07",
         },
         nowUtc: new Date("2026-10-07T10:00:00.000Z"), // Day 3
         challenge,
         limits: defaultLimits,
      });

      assert.equal(multiDayRes.action, "CAP_STOP_ROLLOVER");
      assert.equal(multiDayRes.writes.length, 2);
      assert.equal(multiDayRes.writes[0].dayNumber, 1);
      assert.equal(multiDayRes.writes[0].durationSeconds, 7200);
      assert.equal(multiDayRes.writes[1].dayNumber, 2);
      assert.equal(
         multiDayRes.writes[1].logDate.toISOString(),
         "2026-10-06T00:00:00.000Z"
      );
      assert.equal(multiDayRes.writes[1].durationSeconds, 7200);
      assert.equal(multiDayRes.nextCache.dayNumber, 3);
      assert.equal(multiDayRes.nextCache.hasPersistedRow, false);
   });

   it("Fix 3: capLockAnchor locks old session T0 so a newly started session T1 is not blocked", () => {
      const t0 = new Date("2026-10-05T08:00:00.000Z");
      const t1 = new Date("2026-10-05T12:05:00.000Z");
      const startRes = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T08:00:10.000Z"),
         challenge,
         limits: defaultLimits,
      });

      // Bot sees cap exceeded on T0 while user has already moved to a fresh session T1
      const capRes = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t1.getTime(),
            todayStudyMs: 14400 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T12:06:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(capRes.action, "CAP_STOP");
      assert.equal(capRes.nextCache.capStoppedSessionStartMs, t0.getTime());

      // Next poll: T1 is recognized as a genuinely new session and allowed to START
      const newStartRes = evaluateV2MemberTransition({
         cached: capRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t1.getTime(),
            todayStudyMs: 14400 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T12:06:30.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(newStartRes.action, "START");
      assert.equal(
         newStartRes.writes[0].activeSessionStartedAt.toISOString(),
         t1.toISOString()
      );
   });

   it("Fix 4: non-midnight challenge (event.startAt + 24h) does not double-count dl.sm across Day 1 -> Day 2", () => {
      const nonMidnightChallenge = {
         id: "chal-18z",
         startAt: new Date("2026-10-05T18:00:00.000Z"),
         endAt: new Date("2026-10-12T18:00:00.000Z"),
      };

      // Challenge Day 1 (Oct 5 18:00Z -> Oct 6 18:00Z): user studies 3h at 08:00Z -> 11:00Z on Oct 6
      const s1 = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: new Date("2026-10-06T08:00:00.000Z").getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T08:00:20.000Z"),
         challenge: nonMidnightChallenge,
         limits: defaultLimits,
      });

      const e1 = evaluateV2MemberTransition({
         cached: s1.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 10800 * 1000, // 3h on Oct 6
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T11:00:00.000Z"),
         challenge: nonMidnightChallenge,
         limits: defaultLimits,
      });
      assert.equal(e1.writes[0].dayNumber, 1);
      assert.equal(e1.writes[0].durationSeconds, 10800);

      // Challenge Day 2 starts at Oct 6 18:00Z (logDate = 2026-10-06).
      // YPT still reports studyDate="2026-10-06" with todayStudyMs=10800s from morning!
      const day2Idle = evaluateV2MemberTransition({
         cached: e1.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 10800 * 1000,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T18:05:00.000Z"),
         challenge: nonMidnightChallenge,
         limits: defaultLimits,
      });
      // Must NOT double-credit the 3h onto Day 2!
      assert.equal(day2Idle.action, "NOOP");
      assert.equal(day2Idle.writes.length, 0);

      // User now studies 1h on Day 2 (Oct 6 19:00Z -> 20:00Z), YPT reports 4h total (14400s)
      const day2Start = evaluateV2MemberTransition({
         cached: day2Idle.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: new Date("2026-10-06T19:00:00.000Z").getTime(),
            todayStudyMs: 10800 * 1000,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T19:00:10.000Z"),
         challenge: nonMidnightChallenge,
         limits: defaultLimits,
      });
      assert.equal(day2Start.writes[0].durationSeconds, 0);

      const day2End = evaluateV2MemberTransition({
         cached: day2Start.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 14400 * 1000,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T20:00:00.000Z"),
         challenge: nonMidnightChallenge,
         limits: defaultLimits,
      });
      assert.equal(day2End.writes[0].dayNumber, 2);
      assert.equal(day2End.writes[0].durationSeconds, 3600);
   });

   it("Fix 5A: RESTART avoids [newStartMs, nowMs] overlap and enforces continuous cap on restarted session", () => {
      const t0 = new Date("2026-10-05T10:00:00.000Z");
      const startRes = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T10:00:10.000Z"),
         challenge,
         limits: defaultLimits,
      });

      // User stopped at 10:10 and restarted at 10:12; bot polls at 10:13 (YPT sm still 0)
      const t1 = new Date("2026-10-05T10:12:00.000Z");
      const restartRes = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t1.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T10:13:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(restartRes.action, "RESTART");
      // Previous segment bounded to [10:00, 10:12) = 720s (not 780s up to 10:13!)
      assert.equal(restartRes.writes[0].durationSeconds, 720);
      assert.equal(
         restartRes.writes[0].activeSessionStartedAt.toISOString(),
         t1.toISOString()
      );

      // If a later session t2 is observed after 4h, t1 CAP_STOPs cleanly (15120s) without locking out t2,
      // and t2 then immediately CAP_STOPs on the next evaluation (15120 + 14400 = 29520s).
      const t2 = new Date("2026-10-05T10:20:00.000Z");
      const capT1 = evaluateV2MemberTransition({
         cached: restartRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t2.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T14:30:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(capT1.action, "CAP_STOP");
      assert.equal(capT1.writes[0].status, "CAP_STOPPED");
      assert.equal(capT1.writes[0].durationSeconds, 15120);
      assert.equal(capT1.nextCache.capStoppedSessionStartMs, t1.getTime());

      const capT2 = evaluateV2MemberTransition({
         cached: capT1.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t2.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T14:30:30.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(capT2.action, "CAP_STOP");
      assert.equal(capT2.writes[0].status, "CAP_STOPPED");
      assert.equal(capT2.writes[0].activeSessionStartedAt, null);
      assert.equal(capT2.writes[0].durationSeconds, 29520);
   });

   it("Fix 5B: >24h old sessionStartMs triggers CAP_STOP immediately instead of resetting to nowMs", () => {
      const veryOldStart = new Date("2026-10-04T06:00:00.000Z"); // 28h before 2026-10-05T10:00Z
      const res = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: veryOldStart.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T10:00:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(res.action, "CAP_STOP");
      assert.equal(res.writes[0].durationSeconds, 14400);
      assert.equal(res.writes[0].activeSessionStartedAt, null);
      assert.equal(res.writes[0].status, "CAP_STOPPED");
   });

   it("Bug A: zero-delta stopped second session polled >4h later adds +0s instead of 4h CAP_STOP", () => {
      const t1 = new Date("2026-10-05T08:00:00.000Z");
      const s1 = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t1.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T08:00:10.000Z"),
         challenge,
         limits: defaultLimits,
      });

      const e1 = evaluateV2MemberTransition({
         cached: s1.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 3600 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T09:00:00.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(e1.writes[0].durationSeconds, 3600);

      // Session 2 starts, stops in 5s (todayStudyMs remains 3600s), bot wakes 5h later
      const t2 = new Date("2026-10-05T10:00:00.000Z");
      const s2 = evaluateV2MemberTransition({
         cached: e1.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t2.getTime(),
            todayStudyMs: 3600 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T10:00:02.000Z"),
         challenge,
         limits: defaultLimits,
      });

      const lateWake = evaluateV2MemberTransition({
         cached: s2.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 3600 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T15:00:00.000Z"),
         challenge,
         limits: defaultLimits,
      });

      assert.equal(lateWake.action, "END");
      assert.equal(lateWake.writes[0].durationSeconds, 3600);
      assert.equal(lateWake.writes[0].status, "OFFLINE");
   });

   it("Bug B: keeps CAP_STOPPED status while paused and blocks reopening capped session on unpause", () => {
      const t0 = new Date("2026-10-05T08:00:00.000Z");
      const startRes = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T08:00:10.000Z"),
         challenge,
         limits: defaultLimits,
      });

      const capRes = evaluateV2MemberTransition({
         cached: startRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T12:01:00.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(capRes.action, "CAP_STOP");
      assert.equal(capRes.writes[0].status, "CAP_STOPPED");

      // Next poll: user pauses the capped YPT session -> must NOT overwrite CAP_STOPPED -> PAUSED
      const pausedTick = evaluateV2MemberTransition({
         cached: capRes.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: true,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 14400 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T12:05:00.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(pausedTick.action, "NOOP");
      assert.equal(pausedTick.writes.length, 0);
      assert.equal(pausedTick.nextCache.status, "CAP_STOPPED");

      // User unpauses same capped session t0 -> still blocked as NOOP
      const unpausedTick = evaluateV2MemberTransition({
         cached: pausedTick.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: t0.getTime(),
            todayStudyMs: 14400 * 1000,
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-05T12:10:00.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(unpausedTick.action, "NOOP");
      assert.equal(unpausedTick.writes.length, 0);
   });

   it("Bug D: preserves pre-reset Challenge Day 2 morning hours after negative-timezone (UTC-5) YPT reset", () => {
      // Challenge Day 2: Oct 6 00:00Z -> Oct 7 00:00Z
      // 01:00Z -> 02:00Z (1h = 3600s) while YPT studyDate is still "2026-10-05"
      const s1 = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: new Date("2026-10-06T01:00:00.000Z").getTime(),
            todayStudyMs: 7200 * 1000, // 2h earlier on Oct 5 (before Day 2)
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-06T01:00:15.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(s1.writes[0].dayNumber, 2);
      assert.equal(s1.writes[0].durationSeconds, 0);

      const e1 = evaluateV2MemberTransition({
         cached: s1.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 10800 * 1000, // 7200s + 3600s
            studyDate: "2026-10-05",
         },
         nowUtc: new Date("2026-10-06T02:00:00.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(e1.writes[0].durationSeconds, 3600);

      // 05:00Z: US YPT flips to "2026-10-06" with todayStudyMs=0
      const resetPoll = evaluateV2MemberTransition({
         cached: e1.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 0,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T05:00:30.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(resetPoll.action, "NOOP");
      assert.equal(resetPoll.nextCache.durationSeconds, 3600);

      // 07:15Z: short 15m (900s) external session completed between polls -> 3600 + 900 = 4500s
      const syncExt = evaluateV2MemberTransition({
         cached: resetPoll.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 900 * 1000,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T07:15:00.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(syncExt.action, "SYNC_EXTERNAL");
      assert.equal(syncExt.writes[0].durationSeconds, 4500);

      // 10:00Z -> 12:00Z: 2h (7200s) session -> 4500 + 7200 = 11700s (no morning hours lost!)
      const s2 = evaluateV2MemberTransition({
         cached: syncExt.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: new Date("2026-10-06T10:00:00.000Z").getTime(),
            todayStudyMs: 900 * 1000,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T10:00:20.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(s2.writes[0].durationSeconds, 4500);

      const e2 = evaluateV2MemberTransition({
         cached: s2.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 8100 * 1000, // 900 + 7200
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T12:00:00.000Z"),
         challenge,
         limits: defaultLimits,
      });
      assert.equal(e2.action, "END");
      assert.equal(e2.writes[0].durationSeconds, 11700);
   });

   it("DAY_ROLLOVER with same YPT studyDate does not double-count pre-boundary segment on Day 2", () => {
      const nonMidnightChallenge = {
         id: "chal-18z-roll",
         startAt: new Date("2026-10-05T18:00:00.000Z"),
         endAt: new Date("2026-10-12T18:00:00.000Z"),
      };

      // Day 1 morning: 10:00Z -> 11:00Z (1h = 3600s)
      const s1 = evaluateV2MemberTransition({
         cached: null,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: new Date("2026-10-06T10:00:00.000Z").getTime(),
            todayStudyMs: 0,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T10:00:10.000Z"),
         challenge: nonMidnightChallenge,
         limits: defaultLimits,
      });

      const e1 = evaluateV2MemberTransition({
         cached: s1.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 3600 * 1000,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T11:00:00.000Z"),
         challenge: nonMidnightChallenge,
         limits: defaultLimits,
      });
      assert.equal(e1.writes[0].durationSeconds, 3600);

      // Session 2 starts 17:30Z (Day 1), YPT studyDate is "2026-10-06" with 3600s
      const s2StartMs = new Date("2026-10-06T17:30:00.000Z").getTime();
      const s2 = evaluateV2MemberTransition({
         cached: e1.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: s2StartMs,
            todayStudyMs: 3600 * 1000,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T17:30:10.000Z"),
         challenge: nonMidnightChallenge,
         limits: defaultLimits,
      });

      // Active across 18:00Z challenge boundary while YPT studyDate stays "2026-10-06" (unflushed 3600s)
      const rollover = evaluateV2MemberTransition({
         cached: s2.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: true,
            isPaused: false,
            sessionStartMs: s2StartMs,
            todayStudyMs: 3600 * 1000,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T18:00:15.000Z"),
         challenge: nonMidnightChallenge,
         limits: defaultLimits,
      });
      assert.equal(rollover.action, "DAY_ROLLOVER");
      assert.equal(rollover.writes[0].dayNumber, 1);
      assert.equal(rollover.writes[0].durationSeconds, 5400);
      assert.equal(rollover.writes[1].dayNumber, 2);
      assert.equal(rollover.writes[1].durationSeconds, 0);
      assert.equal(rollover.nextCache.sessionStartYptSeconds, 5400);
      assert.equal(rollover.nextCache.lastYptTodaySeconds, 5400);

      // 19:00Z END: YPT flushes total 2.5h (9000s = 3600 + 1800 + 3600).
      // Day 2 must only receive [18:00Z..19:00Z] = 3600s, NOT 5400s!
      const e2 = evaluateV2MemberTransition({
         cached: rollover.nextCache,
         participantId: "p1",
         userId: "u1",
         member: {
            isStudying: false,
            isPaused: false,
            todayStudyMs: 9000 * 1000,
            studyDate: "2026-10-06",
         },
         nowUtc: new Date("2026-10-06T19:00:00.000Z"),
         challenge: nonMidnightChallenge,
         limits: defaultLimits,
      });
      assert.equal(e2.action, "END");
      assert.equal(e2.writes[0].dayNumber, 2);
      assert.equal(e2.writes[0].durationSeconds, 3600);
   });
});

describe("buildChallengeLockFlushWrite", () => {
   it("flushes open session up to challenge endAt", () => {
      const payload = buildChallengeLockFlushWrite({
         openLog: {
            id: "v2-1",
            participantId: "p1",
            logDate: new Date("2026-10-11T00:00:00.000Z"),
            dayNumber: 7,
            durationSeconds: 3600,
            activeSessionStartedAt: new Date("2026-10-11T23:00:00.000Z"),
            lastSessionStartAt: new Date("2026-10-11T23:00:00.000Z"),
            lastCapStoppedAt: null,
         },
         challenge,
         limits: defaultLimits,
      });

      assert.equal(payload.durationSeconds, 7200);
      assert.equal(payload.dayNumber, 7);
      assert.equal(payload.activeSessionStartedAt, null);
      assert.equal(payload.status, "OFFLINE");
      assert.equal(payload.overflowWrites.length, 0);
   });

   it("splits open session across day boundaries when openLog is on an earlier day", () => {
      // Open on Day 6 at 22:00Z, 4h continuous cap expires on Day 7 at 02:00Z
      const payload = buildChallengeLockFlushWrite({
         openLog: {
            id: "v2-day6",
            participantId: "p1",
            logDate: new Date("2026-10-10T00:00:00.000Z"),
            dayNumber: 6,
            durationSeconds: 1000,
            activeSessionStartedAt: new Date("2026-10-10T22:00:00.000Z"),
            lastSessionStartAt: new Date("2026-10-10T22:00:00.000Z"),
            lastCapStoppedAt: null,
         },
         challenge,
         limits: defaultLimits,
      });

      assert.equal(payload.dayNumber, 6);
      assert.equal(payload.durationSeconds, 1000 + 7200);
      assert.equal(payload.status, "OFFLINE");
      assert.equal(payload.overflowWrites.length, 1);
      assert.equal(payload.overflowWrites[0].dayNumber, 7);
      assert.equal(
         payload.overflowWrites[0].logDate.toISOString(),
         "2026-10-11T00:00:00.000Z"
      );
      assert.equal(payload.overflowWrites[0].addedSeconds, 7200);
      assert.equal(payload.overflowWrites[0].status, "CAP_STOPPED");
   });
});

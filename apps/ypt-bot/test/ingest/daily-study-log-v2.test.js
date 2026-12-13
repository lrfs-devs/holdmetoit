import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
   getStudyLogsV2FlagState,
   isUserEnabledForStudyLogsV2,
   normalizeStudyLogsV2FlagRow,
   resetFeatureFlagsCache,
} from "../../src/config/feature-flags.js";
import { V2SessionCache } from "../../src/ingest/session-cache-v2.js";
import {
   flushOpenV2SessionsForChallenge,
   ingestMembersToDailyStudyLogV2,
} from "../../src/ingest/daily-study-log-v2.js";
import { ingestGroupMembersToDailyStudyLogs } from "../../src/ingest/daily-study-log.js";
import { lockExpiredChallengesAfterGrace } from "../../src/db/challenge-repository.js";
import { prisma } from "../../src/db/client.js";

function createLoggerStub() {
   const records = [];
   return {
      records,
      info: (msg, meta) => records.push({ level: "info", msg, meta }),
      warn: (msg, meta) => records.push({ level: "warn", msg, meta }),
      error: (msg, meta) => records.push({ level: "error", msg, meta }),
      child() {
         return this;
      },
   };
}

describe("study_logs_v2 feature flag gating", () => {
   it("normalizes DISABLED, TARGETED, and GLOBAL modes safely", () => {
      assert.equal(normalizeStudyLogsV2FlagRow(null).enabled, false);
      assert.equal(
         normalizeStudyLogsV2FlagRow({
            rolloutMode: "GLOBAL",
            isDeleted: true,
         }).enabled,
         false
      );

      const targeted = normalizeStudyLogsV2FlagRow({
         rolloutMode: "TARGETED",
         isDeleted: false,
         targets: [{ userId: "user-1" }],
      });
      assert.equal(targeted.enabled, true);
      assert.equal(isUserEnabledForStudyLogsV2(targeted, "user-1"), true);
      assert.equal(isUserEnabledForStudyLogsV2(targeted, "user-2"), false);

      const globalFlag = normalizeStudyLogsV2FlagRow({
         rolloutMode: "GLOBAL",
         isDeleted: false,
         targets: [],
      });
      assert.equal(isUserEnabledForStudyLogsV2(globalFlag, "anyone"), true);
   });
});

describe("ingestMembersToDailyStudyLogV2", () => {
   const challenge = {
      id: "chal-v2",
      title: "Shadow Test",
      startAt: new Date("2026-10-05T00:00:00.000Z"),
      endAt: new Date("2026-10-12T00:00:00.000Z"),
      resultsLockedAt: null,
   };

   const participantMap = new Map([
      [
         "ypt-1",
         {
            participantId: "p-1",
            userId: "user-1",
            yptId: "ypt-1",
         },
      ],
      [
         "ypt-2",
         {
            participantId: "p-2",
            userId: "user-2",
            yptId: "ypt-2",
         },
      ],
   ]);

   it("skips all V2 work when feature flag is DISABLED", async () => {
      let dbCalls = 0;
      const db = {
         dailyStudyLogV2: {
            findMany: async () => {
               dbCalls++;
               return [];
            },
            upsert: async () => {
               dbCalls++;
               return {};
            },
         },
      };

      const res = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [
            { userId: "ypt-1", isStudying: true, sessionStartMs: Date.now() },
         ],
         flagState: {
            key: "study_logs_v2",
            enabled: false,
            rolloutMode: "DISABLED",
            targetUserIds: new Set(),
         },
         cache: new V2SessionCache(),
         db,
         log: createLoggerStub(),
      });

      assert.equal(res.enabled, false);
      assert.equal(res.writesCount, 0);
      assert.equal(dbCalls, 0);
   });

   it("writes only on START and END for targeted users, and 0 writes on mid-session ticks", async () => {
      const upserts = [];
      const db = {
         dailyStudyLogV2: {
            findMany: async () => [],
            upsert: async (args) => {
               upserts.push(args);
               return args;
            },
            updateMany: async () => ({ count: 1 }),
         },
      };
      const cache = new V2SessionCache();
      const flagState = {
         key: "study_logs_v2",
         enabled: true,
         rolloutMode: "TARGETED",
         targetUserIds: new Set(["user-1"]),
      };
      const settings = {
         maxDailyStudySeconds: 20 * 3600,
         maxContinuousSessionSeconds: 4 * 3600,
      };
      const log = createLoggerStub();

      const t0 = new Date("2026-10-05T10:00:00.000Z");

      // Tick 1: user-1 starts studying; user-2 (not targeted) is ignored; 1 write
      const r1 = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: true,
               isPaused: false,
               sessionStartMs: t0.getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
            {
               userId: "ypt-2",
               isStudying: true,
               isPaused: false,
               sessionStartMs: t0.getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T10:00:30.000Z"),
         settings,
         flagState,
         cache,
         db,
         log,
      });

      assert.equal(r1.evaluatedCount, 1);
      assert.equal(r1.writesCount, 1);
      assert.equal(upserts.length, 1);
      assert.equal(upserts[0].create.status, "STUDYING");

      // Tick 2..5: mid-session ticks -> 0 DB writes
      for (let m = 1; m <= 4; m++) {
         const rn = await ingestMembersToDailyStudyLogV2({
            challenge,
            participantMap,
            members: [
               {
                  userId: "ypt-1",
                  isStudying: true,
                  isPaused: false,
                  sessionStartMs: t0.getTime(),
                  todayStudyMs: 0,
                  studyDate: "2026-10-05",
               },
            ],
            nowUtc: new Date(t0.getTime() + m * 60_000),
            settings,
            flagState,
            cache,
            db,
            log,
         });
         assert.equal(rn.writesCount, 0);
         assert.equal(rn.noopCount, 1);
      }
      assert.equal(upserts.length, 1);

      // Tick 6: user-1 ends session after 1h -> 1 DB write
      const rEnd = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: false,
               isPaused: false,
               todayStudyMs: 3600 * 1000,
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T11:00:00.000Z"),
         settings,
         flagState,
         cache,
         db,
         log,
      });

      assert.equal(rEnd.writesCount, 1);
      assert.equal(upserts.length, 2);
      assert.equal(upserts[1].update.durationSeconds, 3600);
      assert.equal(upserts[1].update.activeSessionStartedAt, null);
      assert.equal(upserts[1].update.status, "OFFLINE");
   });

   it("flushes open V2 sessions on challenge lock", async () => {
      const updates = [];
      const db = {
         dailyStudyLogV2: {
            findMany: async () => [
               {
                  id: "row-1",
                  participantId: "p-1",
                  logDate: new Date("2026-10-11T00:00:00.000Z"),
                  dayNumber: 7,
                  durationSeconds: 1000,
                  activeSessionStartedAt: new Date("2026-10-11T23:30:00.000Z"),
                  lastSessionStartAt: new Date("2026-10-11T23:30:00.000Z"),
                  lastCapStoppedAt: null,
               },
            ],
            update: async (args) => {
               updates.push(args);
               return args;
            },
         },
      };

      const flushed = await flushOpenV2SessionsForChallenge({
         challenge,
         settings: {
            maxDailyStudySeconds: 20 * 3600,
            maxContinuousSessionSeconds: 4 * 3600,
         },
         cache: new V2SessionCache(),
         db,
         log: createLoggerStub(),
      });

      assert.equal(flushed, 1);
      assert.equal(updates.length, 1);
      assert.equal(updates[0].data.durationSeconds, 2800);
      assert.equal(updates[0].data.activeSessionStartedAt, null);
      assert.equal(updates[0].data.status, "OFFLINE");
   });
});

describe("Dual-write shadow mode in ingestGroupMembersToDailyStudyLogs", () => {
   const originals = {};

   beforeEach(() => {
      originals.challengeFindFirst = prisma.challenge.findFirst;
      originals.challengeFindMany = prisma.challenge.findMany;
      originals.participantFindMany = prisma.challengeParticipant.findMany;
      originals.v1FindMany = prisma.dailyStudyLog.findMany;
      originals.v1Upsert = prisma.dailyStudyLog.upsert;
      originals.v2FindMany = prisma.dailyStudyLogV2.findMany;
      originals.v2Upsert = prisma.dailyStudyLogV2.upsert;
      originals.auditFindMany = prisma.auditLog.findMany;
      prisma.auditLog.findMany = async () => [];
   });

   afterEach(() => {
      prisma.challenge.findFirst = originals.challengeFindFirst;
      prisma.challenge.findMany = originals.challengeFindMany;
      prisma.challengeParticipant.findMany = originals.participantFindMany;
      prisma.dailyStudyLog.findMany = originals.v1FindMany;
      prisma.dailyStudyLog.upsert = originals.v1Upsert;
      prisma.dailyStudyLogV2.findMany = originals.v2FindMany;
      prisma.dailyStudyLogV2.upsert = originals.v2Upsert;
      prisma.auditLog.findMany = originals.auditFindMany;
   });

   it("runs both V1 DailyStudyLog and V2 DailyStudyLogV2 when study_logs_v2 flag is GLOBAL", async () => {
      const mockChallenge = {
         id: "chal-dual",
         title: "Dual Write",
         startAt: new Date("2026-10-05T00:00:00.000Z"),
         endAt: new Date("2026-10-12T00:00:00.000Z"),
         resultsLockedAt: null,
      };
      const v1Upserts = [];
      const v2Upserts = [];

      prisma.challenge.findFirst = async () => mockChallenge;
      prisma.challenge.findMany = async (args) =>
         args?.where?.endAt?.lte ? [] : [mockChallenge];
      prisma.challengeParticipant.findMany = async () => [
         {
            id: "p-dual",
            challengeId: "chal-dual",
            userId: "u-dual",
            user: {
               id: "u-dual",
               yptId: "8888",
               displayName: "Dual",
               username: "dual",
            },
         },
      ];
      prisma.dailyStudyLog.findMany = async () => [];
      prisma.dailyStudyLog.upsert = async (args) => {
         v1Upserts.push(args);
         return args;
      };
      prisma.dailyStudyLogV2.findMany = async () => [];
      prisma.dailyStudyLogV2.upsert = async (args) => {
         v2Upserts.push(args);
         return args;
      };

      const res = await ingestGroupMembersToDailyStudyLogs(
         "group-1",
         [
            {
               userId: "8888",
               isStudying: true,
               isPaused: false,
               sessionStartMs: new Date("2026-10-05T09:00:00.000Z").getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
         ],
         new Date("2026-10-05T09:00:30.000Z"),
         createLoggerStub(),
         {
            settings: {
               maxDailyStudySeconds: 72000,
               maxContinuousSessionSeconds: 14400,
            },
            v2FlagState: {
               key: "study_logs_v2",
               enabled: true,
               rolloutMode: "GLOBAL",
               targetUserIds: new Set(),
            },
            v2Cache: new V2SessionCache(),
         }
      );

      assert.equal(v1Upserts.length, 1);
      assert.equal(v2Upserts.length, 1);
      assert.equal(res.v2Enabled, true);
      assert.equal(res.v2WritesCount, 1);
      assert.equal(res.hasMutations, true);
   });

   it("Bug C: persists and rehydrates YPT watermarks across bot restarts for non-midnight challenges", async () => {
      const nonMidnightChallenge = {
         id: "chal-restart",
         title: "Non-Midnight Restart",
         startAt: new Date("2026-10-05T18:00:00.000Z"),
         endAt: new Date("2026-10-12T18:00:00.000Z"),
         resultsLockedAt: null,
      };
      const rows = new Map();
      const db = {
         dailyStudyLogV2: {
            findMany: async () =>
               Array.from(rows.values()).sort(
                  (a, b) => b.logDate.getTime() - a.logDate.getTime()
               ),
            upsert: async ({ where, create, update }) => {
               const key = `${where.participantId_logDate.participantId}:${where.participantId_logDate.logDate.toISOString()}`;
               const existing = rows.get(key);
               const next = existing
                  ? { ...existing, ...update }
                  : {
                       id: `row-${rows.size + 1}`,
                       participantId: create.participantId,
                       logDate: create.logDate,
                       ...create,
                    };
               rows.set(key, next);
               return next;
            },
         },
      };
      const flag = {
         key: "study_logs_v2",
         enabled: true,
         rolloutMode: "GLOBAL",
         targetUserIds: new Set(),
      };
      const pMap = new Map([
         ["ypt-1", { participantId: "p-1", userId: "user-1", yptId: "ypt-1" }],
      ]);
      const settings = {
         maxDailyStudySeconds: 72000,
         maxContinuousSessionSeconds: 14400,
      };
      const log = createLoggerStub();

      // Day 1 (Oct 5 18:00Z -> Oct 6 18:00Z): study 3h at Oct 6 08:00Z -> 11:00Z
      const cacheBeforeRestart = new V2SessionCache();
      await ingestMembersToDailyStudyLogV2({
         challenge: nonMidnightChallenge,
         participantMap: pMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: true,
               isPaused: false,
               sessionStartMs: new Date("2026-10-06T08:00:00.000Z").getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-06",
            },
         ],
         nowUtc: new Date("2026-10-06T08:00:10.000Z"),
         flagState: flag,
         cache: cacheBeforeRestart,
         settings,
         log,
         db,
      });
      await ingestMembersToDailyStudyLogV2({
         challenge: nonMidnightChallenge,
         participantMap: pMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: false,
               isPaused: false,
               todayStudyMs: 10800 * 1000,
               studyDate: "2026-10-06",
            },
         ],
         nowUtc: new Date("2026-10-06T11:00:00.000Z"),
         flagState: flag,
         cache: cacheBeforeRestart,
         settings,
         log,
         db,
      });

      // Bot restarts: fresh empty V2SessionCache hydrates watermark from persisted Day 1 DB row
      const cacheAfterRestart = new V2SessionCache();
      const day2IdleRes = await ingestMembersToDailyStudyLogV2({
         challenge: nonMidnightChallenge,
         participantMap: pMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: false,
               isPaused: false,
               todayStudyMs: 10800 * 1000,
               studyDate: "2026-10-06",
            },
         ],
         nowUtc: new Date("2026-10-06T18:05:00.000Z"),
         flagState: flag,
         cache: cacheAfterRestart,
         settings,
         log,
         db,
      });

      assert.equal(day2IdleRes.writesCount, 0);
      assert.equal(cacheAfterRestart.get("p-1").dayNumber, 2);
      assert.equal(cacheAfterRestart.get("p-1").durationSeconds, 0);

      // Next 1h study on Day 2 logs only 3600s, not 14400s
      await ingestMembersToDailyStudyLogV2({
         challenge: nonMidnightChallenge,
         participantMap: pMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: true,
               isPaused: false,
               sessionStartMs: new Date("2026-10-06T19:00:00.000Z").getTime(),
               todayStudyMs: 10800 * 1000,
               studyDate: "2026-10-06",
            },
         ],
         nowUtc: new Date("2026-10-06T19:00:10.000Z"),
         flagState: flag,
         cache: cacheAfterRestart,
         settings,
         log,
         db,
      });
      await ingestMembersToDailyStudyLogV2({
         challenge: nonMidnightChallenge,
         participantMap: pMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: false,
               isPaused: false,
               todayStudyMs: 14400 * 1000,
               studyDate: "2026-10-06",
            },
         ],
         nowUtc: new Date("2026-10-06T20:00:00.000Z"),
         flagState: flag,
         cache: cacheAfterRestart,
         settings,
         log,
         db,
      });

      const day2Row = Array.from(rows.values()).find((r) => r.dayNumber === 2);
      assert.ok(day2Row);
      assert.equal(day2Row.durationSeconds, 3600);
   });

   it("isolates V2 errors from V1 ingestion via try/catch in ingestGroupMembersToDailyStudyLogs", async () => {
      const mockChallenge = {
         id: "chal-v2-err",
         title: "Isolation Test",
         startAt: new Date("2026-10-05T00:00:00.000Z"),
         endAt: new Date("2026-10-12T00:00:00.000Z"),
         resultsLockedAt: null,
      };
      const v1Upserts = [];
      prisma.challenge.findFirst = async () => mockChallenge;
      prisma.challenge.findMany = async (args) =>
         args?.where?.endAt?.lte ? [] : [mockChallenge];
      prisma.challengeParticipant.findMany = async () => [
         {
            id: "p-iso",
            challengeId: "chal-v2-err",
            userId: "u-iso",
            user: {
               id: "u-iso",
               yptId: "7777",
               displayName: "Iso",
               username: "iso",
            },
         },
      ];
      prisma.dailyStudyLog.findMany = async () => [];
      prisma.dailyStudyLog.upsert = async (args) => {
         v1Upserts.push(args);
         return args;
      };
      prisma.dailyStudyLogV2.findMany = async () => {
         throw new Error("Simulated V2 findMany outage");
      };

      const res = await ingestGroupMembersToDailyStudyLogs(
         "group-1",
         [
            {
               userId: "7777",
               isStudying: true,
               isPaused: false,
               sessionStartMs: new Date("2026-10-05T09:00:00.000Z").getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
         ],
         new Date("2026-10-05T09:00:30.000Z"),
         createLoggerStub(),
         {
            settings: {
               maxDailyStudySeconds: 72000,
               maxContinuousSessionSeconds: 14400,
            },
            v2FlagState: {
               key: "study_logs_v2",
               enabled: true,
               rolloutMode: "GLOBAL",
               targetUserIds: new Set(),
            },
            v2Cache: new V2SessionCache(),
         }
      );

      assert.equal(res.success, true);
      assert.equal(v1Upserts.length, 1);
      assert.equal(res.v2Failed, undefined); // surfaced in v2Result logged safely
      assert.equal(res.v2WritesCount, 0);
   });
});

describe("Resilience, cache staleness & flag cache hardening", () => {
   const challenge = {
      id: "chal-res",
      startAt: new Date("2026-10-05T00:00:00.000Z"),
      endAt: new Date("2026-10-12T00:00:00.000Z"),
      resultsLockedAt: null,
   };
   const participantMap = new Map([
      ["ypt-1", { participantId: "p-1", userId: "user-1", yptId: "ypt-1" }],
      ["ypt-2", { participantId: "p-2", userId: "user-2", yptId: "ypt-2" }],
   ]);
   const settings = {
      maxDailyStudySeconds: 72000,
      maxContinuousSessionSeconds: 14400,
   };
   const globalFlag = {
      key: "study_logs_v2",
      enabled: true,
      rolloutMode: "GLOBAL",
      targetUserIds: new Set(),
   };

   it("getStudyLogsV2FlagState bypasses inflightRead on forceRefresh and fails closed on DB error", async () => {
      resetFeatureFlagsCache();
      let resolveSlow;
      let calls = 0;
      const db = {
         featureFlag: {
            findUnique: async () => {
               calls++;
               if (calls === 1) {
                  return new Promise((r) => {
                     resolveSlow = r;
                  });
               }
               if (calls === 2) {
                  return {
                     rolloutMode: "GLOBAL",
                     isDeleted: false,
                     targets: [],
                  };
               }
               throw new Error("DB down");
            },
         },
      };

      const slowPromise = getStudyLogsV2FlagState({
         db,
         log: createLoggerStub(),
      });
      const forced = await getStudyLogsV2FlagState({
         forceRefresh: true,
         db,
         log: createLoggerStub(),
      });
      assert.equal(forced.rolloutMode, "GLOBAL");
      assert.equal(forced.enabled, true);

      // Even if slow stale read finishes now, cache stays on the newer forced GLOBAL result
      resolveSlow({ rolloutMode: "DISABLED", isDeleted: false, targets: [] });
      await slowPromise;

      // DB failure must truly fail closed (DISABLED), NOT serve stale GLOBAL cache!
      const errored = await getStudyLogsV2FlagState({
         forceRefresh: true,
         db,
         log: createLoggerStub(),
      });
      assert.equal(errored.enabled, false);
      assert.equal(errored.rolloutMode, "DISABLED");
      resetFeatureFlagsCache();
   });

   it("uses Promise.allSettled, truncates yptSubject to 128 chars, and skips LOCKED/EXPIRED challenges", async () => {
      const upsertedSubjects = [];
      const db = {
         dailyStudyLogV2: {
            findMany: async () => [],
            upsert: async (args) => {
               if (args.where.participantId_logDate.participantId === "p-1") {
                  throw new Error("Simulated write fail for p-1");
               }
               upsertedSubjects.push(args.create.yptSubject);
               return args;
            },
         },
      };
      const cache = new V2SessionCache();
      const longSubject = "A".repeat(200);
      const res = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: true,
               isPaused: false,
               sessionStartMs: new Date("2026-10-05T10:00:00.000Z").getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
               currentSubject: longSubject,
            },
            {
               userId: "ypt-2",
               isStudying: true,
               isPaused: false,
               sessionStartMs: new Date("2026-10-05T10:00:00.000Z").getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
               currentSubject: longSubject,
            },
         ],
         nowUtc: new Date("2026-10-05T10:00:15.000Z"),
         flagState: globalFlag,
         cache,
         settings,
         db,
         log: createLoggerStub(),
      });

      // p-2 still succeeded and cached despite p-1 failure!
      assert.equal(res.writesCount, 1);
      assert.equal(res.failedWritesCount, 1);
      assert.ok(cache.get("p-2"));
      assert.equal(upsertedSubjects[0].length, 128);

      // Post-lock fallback challenge must skip V2 writes
      const lockedRes = await ingestMembersToDailyStudyLogV2({
         challenge: {
            ...challenge,
            resultsLockedAt: new Date("2026-10-12T00:00:00.000Z"),
         },
         participantMap,
         members: [],
         nowUtc: new Date("2026-10-12T00:05:00.000Z"),
         flagState: globalFlag,
         cache,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(lockedRes.skippedReason, "CHALLENGE_ENDED_OR_LOCKED");
      assert.equal(lockedRes.writesCount, 0);
      assert.equal(cache.get("p-2"), null);
   });

   it("clears/evicts cache on DISABLED/TARGETED changes, syncs warm isOverride rows, and clears activeSessionStartedAt in UPDATE_STATUS_ONLY", async () => {
      let returnOverride = false;
      const updateManyCalls = [];
      const db = {
         dailyStudyLogV2: {
            findMany: async () =>
               returnOverride
                  ? [
                       {
                          id: "ov-1",
                          participantId: "p-1",
                          logDate: new Date("2026-10-05T00:00:00.000Z"),
                          dayNumber: 1,
                          durationSeconds: 5000,
                          activeSessionStartedAt: new Date(
                             "2026-10-05T10:00:00.000Z"
                          ),
                          lastSessionStartAt: new Date(
                             "2026-10-05T10:00:00.000Z"
                          ),
                          lastCapStoppedAt: null,
                          status: "OFFLINE",
                          isOverride: true,
                          yptSubject: null,
                       },
                    ]
                  : [],
            upsert: async (args) => args,
            updateMany: async (args) => {
               updateManyCalls.push(args);
               return { count: 1 };
            },
         },
      };
      const cache = new V2SessionCache();
      const targetedFlag = {
         key: "study_logs_v2",
         enabled: true,
         rolloutMode: "TARGETED",
         targetUserIds: new Set(["user-1"]),
      };

      await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: true,
               isPaused: false,
               sessionStartMs: new Date("2026-10-05T10:00:00.000Z").getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T10:00:10.000Z"),
         flagState: targetedFlag,
         cache,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.ok(cache.get("p-1"));

      // Admin overrides p-1 in DB while cache is warm -> next tick picks up isOverride=true and clears activeSessionStartedAt
      returnOverride = true;
      const ovRes = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: true,
               isPaused: false,
               sessionStartMs: new Date("2026-10-05T10:00:00.000Z").getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T10:05:00.000Z"),
         flagState: targetedFlag,
         cache,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(ovRes.actions.OVERRIDE_STATUS, 1);
      assert.equal(updateManyCalls[0].data.activeSessionStartedAt, null);
      assert.equal(cache.get("p-1").durationSeconds, 5000);

      // Removing user-1 from TARGETED evicts p-1
      await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [{ userId: "ypt-1", isStudying: false }],
         nowUtc: new Date("2026-10-05T10:06:00.000Z"),
         flagState: {
            key: "study_logs_v2",
            enabled: true,
            rolloutMode: "TARGETED",
            targetUserIds: new Set(["user-2"]),
         },
         cache,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(cache.get("p-1"), null);

      // Flipping to DISABLED clears remaining cache
      cache.set("p-2", { participantId: "p-2", challengeId: challenge.id });
      await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [],
         nowUtc: new Date("2026-10-05T10:07:00.000Z"),
         flagState: {
            key: "study_logs_v2",
            enabled: false,
            rolloutMode: "DISABLED",
            targetUserIds: new Set(),
         },
         cache,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(cache.get("p-2"), null);
   });

   it("never awards phantom 4h CAP_STOP when member disappears from members or during partial group fetch failures", async () => {
      const upserts = [];
      const db = {
         dailyStudyLogV2: {
            findMany: async () => [],
            upsert: async (args) => {
               upserts.push(args);
               return args;
            },
         },
      };
      const cache = new V2SessionCache();
      await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: true,
               isPaused: false,
               sessionStartMs: new Date("2026-10-05T08:00:00.000Z").getTime(),
               todayStudyMs: 1800 * 1000,
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T08:00:10.000Z"),
         flagState: globalFlag,
         cache,
         settings,
         db,
         log: createLoggerStub(),
      });

      // Partial group fetch failure 5h later: member missing -> skipped cleanly, stays STUDYING
      const partialRes = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [],
         nowUtc: new Date("2026-10-05T13:00:00.000Z"),
         flagState: globalFlag,
         cache,
         settings,
         hasPartialGroupFailure: true,
         db,
         log: createLoggerStub(),
      });
      assert.equal(partialRes.writesCount, 0);
      assert.equal(cache.get("p-1").status, "STUDYING");

      // Full group fetch succeeds 5h later, member still missing -> closes cleanly at +0s (1800s), NO +14400s phantom!
      const missingRes = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [],
         nowUtc: new Date("2026-10-05T13:01:00.000Z"),
         flagState: globalFlag,
         cache,
         settings,
         hasPartialGroupFailure: false,
         db,
         log: createLoggerStub(),
      });
      assert.equal(missingRes.actions.MISSING_CLOSE, 1);
      assert.equal(upserts[upserts.length - 1].update.durationSeconds, 1800);
      assert.equal(upserts[upserts.length - 1].update.status, "OFFLINE");
   });

   it("flushOpenV2SessionsForChallenge sets capStoppedSessionStartMs in cache when CAP_STOPPED", async () => {
      const t0 = new Date("2026-10-05T08:00:00.000Z");
      const db = {
         dailyStudyLogV2: {
            findMany: async () => [
               {
                  id: "row-cap",
                  participantId: "p-1",
                  logDate: new Date("2026-10-05T00:00:00.000Z"),
                  dayNumber: 1,
                  durationSeconds: 0,
                  activeSessionStartedAt: t0,
                  lastSessionStartAt: t0,
                  lastCapStoppedAt: null,
               },
            ],
            update: async (args) => args,
         },
      };
      const cache = new V2SessionCache();
      cache.challengeId = "chal-res";
      cache.set("p-1", {
         participantId: "p-1",
         userId: "user-1",
         challengeId: "chal-res",
         logDateKey: "2026-10-05",
         dayNumber: 1,
         durationSeconds: 0,
         activeSessionStartedAtMs: t0.getTime(),
         lastSessionStartMs: t0.getTime(),
         lastCapStoppedAtMs: null,
         capStoppedSessionStartMs: null,
         status: "STUDYING",
         isOverride: false,
         hasPersistedRow: true,
      });

      const count = await flushOpenV2SessionsForChallenge({
         challenge,
         settings,
         cache,
         db,
         log: createLoggerStub(),
      });
      assert.equal(count, 1);
      assert.equal(cache.get("p-1").status, "CAP_STOPPED");
      assert.equal(cache.get("p-1").capStoppedSessionStartMs, t0.getTime());
   });

   it("checks lifecycle.state (LOCKED/EXPIRED), ignores future resultsLockedAt, and gates flushOpenV2SessionsForChallenge by flag and isOverride: false", async () => {
      const findManyArgs = [];
      let v2Updates = 0;
      let returnOvRows = false;
      const db = {
         featureFlag: {
            findUnique: async () => ({
               rolloutMode: "DISABLED",
               isDeleted: false,
               targets: [],
            }),
         },
         dailyStudyLogV2: {
            findMany: async (args) => {
               findManyArgs.push(args);
               if (!returnOvRows) return [];
               return [
                  {
                     id: "row-ov",
                     participantId: "p-1",
                     logDate: new Date("2026-10-05T00:00:00.000Z"),
                     dayNumber: 1,
                     durationSeconds: 5000,
                     activeSessionStartedAt: new Date(
                        "2026-10-05T08:00:00.000Z"
                     ),
                     lastSessionStartAt: new Date("2026-10-05T08:00:00.000Z"),
                     lastCapStoppedAt: null,
                     isOverride: true,
                  },
               ];
            },
            upsert: async (args) => args,
            update: async (args) => {
               v2Updates++;
               return args;
            },
         },
      };

      // 1. resolvedLifecycle.state === "EXPIRED" skips V2 even when endAt not yet compared
      const expiredByState = await ingestMembersToDailyStudyLogV2({
         challenge: { ...challenge, resultsLockedAt: null },
         lifecycle: { state: "EXPIRED", canIngest: false },
         participantMap,
         members: [],
         nowUtc: new Date("2026-10-05T10:00:00.000Z"),
         flagState: globalFlag,
         cache: new V2SessionCache(),
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(expiredByState.skippedReason, "CHALLENGE_ENDED_OR_LOCKED");

      // 2. Future resultsLockedAt with state: "ACTIVE" must NOT prematurely skip
      const futureLockActive = await ingestMembersToDailyStudyLogV2({
         challenge: {
            ...challenge,
            resultsLockedAt: new Date("2026-10-12T00:00:00.000Z"),
         },
         lifecycle: { state: "ACTIVE", canIngest: true },
         participantMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: true,
               isPaused: false,
               sessionStartMs: new Date("2026-10-05T10:00:00.000Z").getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T10:00:10.000Z"),
         flagState: globalFlag,
         cache: new V2SessionCache(),
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(futureLockActive.skippedReason, undefined);
      assert.equal(futureLockActive.actions.START, 1);

      // 3. flushOpenV2SessionsForChallenge skips DB when study_logs_v2 is DISABLED
      resetFeatureFlagsCache();
      returnOvRows = true;
      const disabledFlush = await flushOpenV2SessionsForChallenge({
         challenge,
         settings,
         cache: new V2SessionCache(),
         db,
         log: createLoggerStub(),
      });
      assert.equal(disabledFlush, 0);
      assert.equal(findManyArgs.length, 1); // only from step 2, not from disabled flush!

      // 4. When enabled, flushOpenV2SessionsForChallenge passes isOverride: false & skips overridden rows
      const ovFlush = await flushOpenV2SessionsForChallenge({
         challenge,
         settings,
         flagState: globalFlag,
         cache: new V2SessionCache(),
         db,
         log: createLoggerStub(),
      });
      assert.equal(ovFlush, 0);
      assert.equal(v2Updates, 0);
      assert.equal(findManyArgs[1].where.isOverride, false);
      resetFeatureFlagsCache();
   });

   it("isolates V2 flush errors in lockExpiredChallengesAfterGrace so V1 reconciliation still succeeds", async () => {
      resetFeatureFlagsCache();
      const orig = {
         auditFindMany: prisma.auditLog.findMany,
         auditCreate: prisma.auditLog.create,
         chalFindMany: prisma.challenge.findMany,
         chalUpdateMany: prisma.challenge.updateMany,
         chalFindUnique: prisma.challenge.findUnique,
         flagFindUnique: prisma.featureFlag.findUnique,
         v2FindMany: prisma.dailyStudyLogV2.findMany,
         transaction: prisma.$transaction,
      };
      const auditActions = [];
      let v1ReconcileCalled = false;
      let v2FindManyThrows = false;

      prisma.auditLog.findMany = async () => [];
      prisma.auditLog.create = async (args) => {
         auditActions.push(args.data.actionType);
         return args;
      };
      prisma.challenge.findMany = async () => [
         {
            id: "chal-v2-outage",
            title: "Outage Lock",
            startAt: new Date("2026-10-05T00:00:00.000Z"),
            endAt: new Date("2026-10-12T00:00:00.000Z"),
            resultsLockedAt: null,
         },
      ];
      prisma.challenge.updateMany = async () => ({ count: 1 });
      prisma.challenge.findUnique = async () => {
         v1ReconcileCalled = true;
         return {
            id: "chal-v2-outage",
            startAt: new Date("2026-10-05T00:00:00.000Z"),
            endAt: new Date("2026-10-12T00:00:00.000Z"),
            teams: [],
            participants: [],
         };
      };
      prisma.$transaction = async (fn) =>
         fn({
            challengeParticipant: { updateMany: async () => ({ count: 0 }) },
            punishmentRecord: {
               deleteMany: async () => ({ count: 0 }),
               createMany: async () => ({ count: 0 }),
            },
         });
      prisma.featureFlag.findUnique = async () => ({
         rolloutMode: "GLOBAL",
         isDeleted: false,
         targets: [],
      });
      prisma.dailyStudyLogV2.findMany = async () => {
         v2FindManyThrows = true;
         throw new Error("column does not exist");
      };

      try {
         const locked = await lockExpiredChallengesAfterGrace(
            new Date("2026-10-12T00:01:00.000Z"),
            createLoggerStub(),
            { settings }
         );
         assert.equal(locked.length, 1);
         assert.equal(v2FindManyThrows, true);
         assert.equal(v1ReconcileCalled, true);
         assert.ok(auditActions.includes("CHALLENGE_LOCKED"));
         assert.equal(auditActions.includes("RECONCILIATION_FAILED"), false);
      } finally {
         prisma.auditLog.findMany = orig.auditFindMany;
         prisma.auditLog.create = orig.auditCreate;
         prisma.challenge.findMany = orig.chalFindMany;
         prisma.challenge.updateMany = orig.chalUpdateMany;
         prisma.challenge.findUnique = orig.chalFindUnique;
         prisma.featureFlag.findUnique = orig.flagFindUnique;
         prisma.dailyStudyLogV2.findMany = orig.v2FindMany;
         prisma.$transaction = orig.transaction;
         resetFeatureFlagsCache();
      }
   });
});

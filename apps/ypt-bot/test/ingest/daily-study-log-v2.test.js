import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
   getStudyLogsV2FlagState,
   isUserEnabledForStudyLogsV2,
   normalizeStudyLogsV2FlagRow,
   resetFeatureFlagsCache,
} from "../../src/config/feature-flags.js";
import {
   ensureV2CacheHydrated,
   hydrateCacheEntryFromRow,
   V2SessionCache,
} from "../../src/ingest/session-cache-v2.js";
import {
   flushOpenV2SessionsForChallenge,
   flushOpenV2SessionsForLockedChallenges,
   ingestMembersToDailyStudyLogV2,
} from "../../src/ingest/daily-study-log-v2.js";
import { ingestGroupMembersToDailyStudyLogs } from "../../src/ingest/daily-study-log.js";
import { lockExpiredChallengesAfterGrace } from "../../src/db/challenge-repository.js";
import { withCronLog } from "../../src/db/cron-log-repository.js";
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

   it("checks DB once on cold DISABLED startup then skips steady DISABLED polls when confirmed clean", async () => {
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

      const cache = new V2SessionCache();
      const disabledFlag = {
         key: "study_logs_v2",
         enabled: false,
         rolloutMode: "DISABLED",
         targetUserIds: new Set(),
      };

      const res1 = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [
            { userId: "ypt-1", isStudying: true, sessionStartMs: Date.now() },
         ],
         flagState: disabledFlag,
         cache,
         db,
         log: createLoggerStub(),
      });

      assert.equal(res1.enabled, false);
      assert.equal(res1.writesCount, 0);
      assert.equal(dbCalls, 1);

      const res2 = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [
            { userId: "ypt-1", isStudying: true, sessionStartMs: Date.now() },
         ],
         flagState: disabledFlag,
         cache,
         db,
         log: createLoggerStub(),
      });

      assert.equal(res2.enabled, false);
      assert.equal(res2.writesCount, 0);
      assert.equal(dbCalls, 1);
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
      originals.$transaction = prisma.$transaction;
      originals.$queryRaw = prisma.$queryRaw;
      originals.challengeFindUnique = prisma.challenge.findUnique;
      originals.challengeFindFirst = prisma.challenge.findFirst;
      originals.challengeFindMany = prisma.challenge.findMany;
      originals.participantFindMany = prisma.challengeParticipant.findMany;
      originals.v1FindMany = prisma.dailyStudyLog.findMany;
      originals.v1Upsert = prisma.dailyStudyLog.upsert;
      originals.v2FindMany = prisma.dailyStudyLogV2.findMany;
      originals.v2Upsert = prisma.dailyStudyLogV2.upsert;
      originals.auditFindMany = prisma.auditLog.findMany;
      prisma.$transaction = async (fn) => fn(prisma);
      prisma.$queryRaw = async () => [];
      prisma.challenge.findUnique = async () => null;
      prisma.auditLog.findMany = async () => [];
   });

   afterEach(() => {
      prisma.$transaction = originals.$transaction;
      prisma.$queryRaw = originals.$queryRaw;
      prisma.challenge.findUnique = originals.challengeFindUnique;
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
      assert.equal(res.v2Failed, true);
      assert.equal(res.hasErrors, true);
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

      const nonForced = await getStudyLogsV2FlagState({
         db,
         log: createLoggerStub(),
      });
      assert.equal(nonForced.rolloutMode, "GLOBAL");
      assert.equal(calls, 2);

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

      // 3. flushOpenV2SessionsForChallenge STILL flushes pre-existing open non-override rows
      // even if study_logs_v2 was flipped to DISABLED (clamped strictly to endAt), skipping overrides.
      resetFeatureFlagsCache();
      returnOvRows = true;
      const disabledFlush = await flushOpenV2SessionsForChallenge({
         challenge,
         settings,
         cache: new V2SessionCache(),
         db,
         log: createLoggerStub(),
      });
      assert.equal(disabledFlush, 0); // skipped because the only open row has isOverride: true
      assert.equal(v2Updates, 0);
      assert.equal(findManyArgs.length, 2);
      assert.equal(findManyArgs[1].where.isOverride, false);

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
      assert.equal(findManyArgs[2].where.isOverride, false);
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

describe("Critical Review Fixes (PR #344): Cache, CronLog Error Propagation & Lock Sweep", () => {
   const challenge = {
      id: "chal-crit",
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

   it("Review #8: keeps cache.challengeId unset when cold hydration DB read fails so next poll retries cleanly", async () => {
      const cache = new V2SessionCache();
      let calls = 0;
      const db = {
         dailyStudyLogV2: {
            findMany: async () => {
               calls++;
               if (calls === 1) {
                  throw new Error("Transient DB read error");
               }
               return [
                  {
                     id: "v2-1",
                     participantId: "p-1",
                     logDate: new Date("2026-10-05T00:00:00.000Z"),
                     dayNumber: 1,
                     durationSeconds: 1800,
                     activeSessionStartedAt: null,
                     lastSessionStartAt: null,
                     lastCapStoppedAt: null,
                     capStoppedSessionStartAt: null,
                     status: "OFFLINE",
                     isOverride: false,
                     yptSubject: null,
                  },
               ];
            },
         },
      };

      await assert.rejects(
         () =>
            ensureV2CacheHydrated({
               cache,
               challenge,
               participantMap,
               nowUtc: new Date("2026-10-05T10:00:00.000Z"),
               db,
            }),
         /Transient DB read error/
      );
      assert.equal(cache.challengeId, null);

      await ensureV2CacheHydrated({
         cache,
         challenge,
         participantMap,
         nowUtc: new Date("2026-10-05T10:00:30.000Z"),
         db,
      });
      assert.equal(cache.challengeId, challenge.id);
      assert.equal(cache.get("p-1").durationSeconds, 1800);
   });

   it("Review #9: batch-loads persisted rows on warm path for newly targeted or un-overridden participants", async () => {
      const cache = new V2SessionCache();
      cache.challengeId = challenge.id;
      // Simulate p-1 having an override on Oct 5 that was just cleared in DB
      cache.set("p-1", {
         participantId: "p-1",
         userId: "user-1",
         challengeId: challenge.id,
         logDateKey: "2026-10-05",
         dayNumber: 1,
         durationSeconds: 9999,
         isOverride: true,
         status: "OFFLINE",
      });
      // p-2 was never checked yet on this warm cache (e.g., newly enrolled/targeted)
      const findManyCalls = [];
      const db = {
         dailyStudyLogV2: {
            findMany: async (args) => {
               findManyCalls.push(args);
               if (args?.where?.isOverride === true) {
                  return []; // p-1 was un-overridden!
               }
               return [
                  {
                     id: "v2-p1",
                     participantId: "p-1",
                     logDate: new Date("2026-10-05T00:00:00.000Z"),
                     dayNumber: 1,
                     durationSeconds: 2400,
                     activeSessionStartedAt: null,
                     lastSessionStartAt: null,
                     lastCapStoppedAt: null,
                     capStoppedSessionStartAt: null,
                     status: "OFFLINE",
                     isOverride: false,
                     yptSubject: null,
                  },
                  {
                     id: "v2-p2",
                     participantId: "p-2",
                     logDate: new Date("2026-10-05T00:00:00.000Z"),
                     dayNumber: 1,
                     durationSeconds: 3600,
                     activeSessionStartedAt: null,
                     lastSessionStartAt: null,
                     lastCapStoppedAt: null,
                     capStoppedSessionStartAt: null,
                     status: "OFFLINE",
                     isOverride: false,
                     yptSubject: null,
                  },
               ];
            },
         },
      };

      await ensureV2CacheHydrated({
         cache,
         challenge,
         participantMap,
         nowUtc: new Date("2026-10-05T10:00:00.000Z"),
         db,
      });

      assert.equal(findManyCalls.length, 2); // 1 override query + 1 warm batch query for [p-1, p-2]
      assert.equal(cache.get("p-1").isOverride, false);
      assert.equal(cache.get("p-1").durationSeconds, 2400);
      assert.equal(cache.get("p-2").durationSeconds, 3600);

      // Next warm poll does NOT re-query batch load (only 1 override query)
      await ensureV2CacheHydrated({
         cache,
         challenge,
         participantMap,
         nowUtc: new Date("2026-10-05T10:00:30.000Z"),
         db,
      });
      assert.equal(findManyCalls.length, 3);
   });

   it("Review #6 hydration: restores capStoppedSessionStartAt even when DB row status is OFFLINE after multi-day rollover", () => {
      const capAnchor = new Date("2026-10-05T22:00:00.000Z");
      const hydrated = hydrateCacheEntryFromRow(
         {
            id: "v2-day2",
            participantId: "p-1",
            logDate: new Date("2026-10-06T00:00:00.000Z"),
            dayNumber: 2,
            durationSeconds: 7200,
            activeSessionStartedAt: null,
            lastSessionStartAt: capAnchor,
            lastCapStoppedAt: new Date("2026-10-07T10:00:00.000Z"),
            capStoppedSessionStartAt: capAnchor,
            status: "OFFLINE",
            isOverride: false,
            yptSubject: null,
         },
         "user-1",
         challenge
      );

      assert.equal(hydrated.capStoppedSessionStartMs, capAnchor.getTime());
   });

   it("Review #10: withCronLog writes FAILED CronLog row on hasErrors=true while writing 0 rows on clean NOOP", async () => {
      const createdRows = [];
      const db = {
         cronLog: {
            create: async (args) => {
               createdRows.push(args.data);
               return { id: `cron-${createdRows.length}` };
            },
            update: async () => ({}),
         },
      };
      const meta = {
         jobName: "YPT_INGEST",
         trigger: "interval",
         onlyOnMutationOrError: true,
         shouldLogResult: (result) =>
            Boolean(result?.hasMutations || result?.hasErrors),
      };

      // Clean NOOP (hasMutations=false, hasErrors=false) -> 0 CronLog rows
      await withCronLog(
         meta,
         async () => ({
            challengeId: challenge.id,
            hasMutations: false,
            hasErrors: false,
         }),
         { db, log: createLoggerStub() }
      );
      assert.equal(createdRows.length, 0);

      // Partial/V2 error run (hasMutations=false, hasErrors=true) -> 1 FAILED CronLog row
      await withCronLog(
         meta,
         async () => ({
            challengeId: challenge.id,
            hasMutations: false,
            hasErrors: true,
            errorSummary: "v2_ingest_failed, partial_group_fetch_failure",
         }),
         { db, log: createLoggerStub() }
      );
      assert.equal(createdRows.length, 1);
      assert.equal(createdRows[0].status, "FAILED");
      assert.match(createdRows[0].errorMessage, /v2_ingest_failed/);
   });

   it("Review #11 & #12: DISABLED closes cached pre-existing open sessions immediately and sweep flushes already-locked challenges", async () => {
      const updates = [];
      const db = {
         dailyStudyLogV2: {
            findMany: async () => [
               {
                  id: "v2-open-1",
                  participantId: "p-1",
                  logDate: new Date("2026-10-05T00:00:00.000Z"),
                  dayNumber: 1,
                  durationSeconds: 600,
                  activeSessionStartedAt: new Date("2026-10-05T10:00:00.000Z"),
                  lastSessionStartAt: new Date("2026-10-05T10:00:00.000Z"),
                  lastCapStoppedAt: null,
                  isOverride: false,
                  participant: {
                     challenge: {
                        id: "chal-locked-sweep",
                        title: "Locked Challenge",
                        startAt: new Date("2026-10-05T00:00:00.000Z"),
                        endAt: new Date("2026-10-12T00:00:00.000Z"),
                        resultsLockedAt: new Date("2026-10-12T00:00:00.000Z"),
                     },
                  },
               },
            ],
            update: async (args) => {
               updates.push(args);
               return args;
            },
         },
      };

      // 1. Pre-existing open session in cache when flag flips to DISABLED -> closes immediately up to nowUtc
      const cache = new V2SessionCache();
      cache.challengeId = challenge.id;
      cache.set("p-1", {
         participantId: "p-1",
         userId: "user-1",
         challengeId: challenge.id,
         logDateKey: "2026-10-05",
         dayNumber: 1,
         durationSeconds: 600,
         activeSessionStartedAtMs: new Date(
            "2026-10-05T10:00:00.000Z"
         ).getTime(),
         isOverride: false,
      });

      const disabledRes = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [],
         nowUtc: new Date("2026-10-05T10:15:00.000Z"),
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

      assert.equal(disabledRes.enabled, false);
      assert.equal(disabledRes.writesCount, 1);
      assert.equal(disabledRes.actions.DISABLED_CLOSE, 1);
      assert.equal(cache.get("p-1"), null);
      assert.equal(updates[0].data.durationSeconds, 600 + 900);
      assert.equal(updates[0].data.activeSessionStartedAt, null);

      // 2. Independent sweep flushes open rows on already-locked challenges clamped strictly at challenge.endAt
      updates.length = 0;
      const swept = await flushOpenV2SessionsForLockedChallenges({
         nowUtc: new Date("2026-10-12T01:00:00.000Z"),
         settings,
         cache: new V2SessionCache(),
         db,
         log: createLoggerStub(),
      });
      assert.equal(swept, 1);
      assert.equal(updates.length, 1);
      assert.equal(updates[0].data.status, "CAP_STOPPED");
      assert.equal(updates[0].data.durationSeconds, 600 + 14400);
   });

   it("Section B #1 & #4: skips UPCOMING before hydration and aborts START write when challenge locks inside tx", async () => {
      let hydratedQueries = 0;
      const upserts = [];
      const db = {
         $transaction: async (fn) => fn(db),
         $queryRaw: async () => [{ id: challenge.id }],
         challenge: {
            findUnique: async () => ({
               id: challenge.id,
               isDeleted: false,
               endAt: challenge.endAt,
               resultsLockedAt: new Date("2026-10-05T10:00:05.000Z"), // concurrent lock just committed!
            }),
         },
         dailyStudyLogV2: {
            findMany: async () => {
               hydratedQueries++;
               return [];
            },
            upsert: async (args) => {
               upserts.push(args);
               return args;
            },
         },
      };

      const flagState = {
         key: "study_logs_v2",
         enabled: true,
         rolloutMode: "GLOBAL",
         targetUserIds: new Set(),
      };

      // #4: UPCOMING skips before DB hydration
      const upcomingRes = await ingestMembersToDailyStudyLogV2({
         challenge,
         lifecycle: { state: "UPCOMING" },
         participantMap,
         members: [
            { userId: "ypt-1", isStudying: true, sessionStartMs: Date.now() },
         ],
         nowUtc: new Date("2026-10-04T23:55:00.000Z"),
         flagState,
         cache: new V2SessionCache(),
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(upcomingRes.skippedReason, "CHALLENGE_UPCOMING");
      assert.equal(hydratedQueries, 0);

      // #1: Concurrent lock inside tx aborts START upsert and clears cache cleanly
      const raceCache = new V2SessionCache();
      const raceRes = await ingestMembersToDailyStudyLogV2({
         challenge,
         lifecycle: { state: "ACTIVE" },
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
         flagState,
         cache: raceCache,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(raceRes.writesCount, 0);
      assert.equal(upserts.length, 0);
      assert.equal(raceCache.challengeId, null);
   });

   it("Section B #5: isolates challenge.findUnique errors during RECONCILIATION_FAILED retries so V1 still settles", async () => {
      const orig = {
         auditFindMany: prisma.auditLog.findMany,
         auditDelete: prisma.auditLog.delete,
         chalFindMany: prisma.challenge.findMany,
         chalFindUnique: prisma.challenge.findUnique,
      };
      const deletedAuditIds = [];
      let v1RetryCalled = false;

      prisma.auditLog.findMany = async () => [
         { id: "audit-retry-1", challengeId: "chal-retry-1" },
      ];
      prisma.auditLog.delete = async ({ where }) => {
         deletedAuditIds.push(where.id);
         return {};
      };
      prisma.challenge.findMany = async () => [];
      prisma.challenge.findUnique = async (args) => {
         // First call is for V2 flush metadata (select without teams/participants) -> simulate outage!
         if (args?.select && !args?.include) {
            throw new Error("Transient metadata lookup failure");
         }
         v1RetryCalled = true;
         return {
            id: "chal-retry-1",
            startAt: new Date("2026-10-05T00:00:00.000Z"),
            endAt: new Date("2026-10-12T00:00:00.000Z"),
            teams: [],
            participants: [],
         };
      };

      const origTx = prisma.$transaction;
      prisma.$transaction = async (fn) =>
         fn({
            challengeParticipant: { updateMany: async () => ({ count: 0 }) },
            punishmentRecord: {
               deleteMany: async () => ({ count: 0 }),
               createMany: async () => ({ count: 0 }),
            },
         });

      try {
         await lockExpiredChallengesAfterGrace(
            new Date("2026-10-12T00:05:00.000Z"),
            createLoggerStub(),
            { settings }
         );
         assert.equal(v1RetryCalled, true);
         assert.deepEqual(deletedAuditIds, ["audit-retry-1"]);
      } finally {
         prisma.auditLog.findMany = orig.auditFindMany;
         prisma.auditLog.delete = orig.auditDelete;
         prisma.challenge.findMany = orig.chalFindMany;
         prisma.challenge.findUnique = orig.chalFindUnique;
         prisma.$transaction = origTx;
      }
   });

   it("persists END provisionalCreditSeconds and reconciles delayed YPT flush across simulated bot restart", async () => {
      const persistedRows = new Map();
      const db = {
         dailyStudyLogV2: {
            findMany: async () => Array.from(persistedRows.values()),
            upsert: async ({ where, create, update }) => {
               const key = `${where.participantId_logDate.participantId}:${where.participantId_logDate.logDate.toISOString().slice(0, 10)}`;
               const existing = persistedRows.get(key);
               const merged = existing
                  ? { ...existing, ...update }
                  : {
                       id: "row-prov-1",
                       ...create,
                       capStoppedSessionStartAt:
                          create.capStoppedSessionStartAt ?? null,
                    };
               persistedRows.set(key, merged);
               return merged;
            },
         },
      };
      const flagState = {
         key: "study_logs_v2",
         enabled: true,
         rolloutMode: "GLOBAL",
         targetUserIds: new Set(),
      };
      const singleParticipantMap = new Map([
         ["ypt-1", { participantId: "p-1", userId: "user-1", yptId: "ypt-1" }],
      ]);

      const cache1 = new V2SessionCache();
      // 1. START at 10:00Z
      await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap: singleParticipantMap,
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
         flagState,
         cache: cache1,
         settings,
         db,
         log: createLoggerStub(),
      });

      // 2. END at 11:00Z while YPT dl.sm is still 0 -> persists provisionalCreditSeconds=3600
      await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap: singleParticipantMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: false,
               isPaused: false,
               sessionStartMs: null,
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T11:00:00.000Z"),
         flagState,
         cache: cache1,
         settings,
         db,
         log: createLoggerStub(),
      });
      const storedAfterEnd = persistedRows.get("p-1:2026-10-05");
      assert.equal(storedAfterEnd.durationSeconds, 3600);
      assert.equal(storedAfterEnd.provisionalCreditSeconds, 3600);
      assert.equal(storedAfterEnd.provisionalCreditYptDate, "2026-10-05");

      // 3. Simulate FULL bot container restart (empty V2SessionCache) before YPT flushes!
      const restartedCache = new V2SessionCache();
      const delayedFlushRes = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap: singleParticipantMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: false,
               isPaused: false,
               sessionStartMs: null,
               todayStudyMs: 3600 * 1000, // delayed YPT flush
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T11:00:30.000Z"),
         flagState,
         cache: restartedCache,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(delayedFlushRes.actions.NOOP, 1);
      assert.equal(delayedFlushRes.writesCount, 0);
      assert.equal(persistedRows.get("p-1:2026-10-05").durationSeconds, 3600);

      // 4. Even after another restart, separate 1800s offline session (total 5400s) adds ONLY +1800s!
      const restartedCache2 = new V2SessionCache();
      const extraSessionRes = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap: singleParticipantMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: false,
               isPaused: false,
               sessionStartMs: null,
               todayStudyMs: 5400 * 1000,
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T11:30:30.000Z"),
         flagState,
         cache: restartedCache2,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(extraSessionRes.actions.SYNC_EXTERNAL, 1);
      const storedFinal = persistedRows.get("p-1:2026-10-05");
      assert.equal(storedFinal.durationSeconds, 5400);
      assert.equal(storedFinal.provisionalCreditSeconds, 0);
      assert.equal(storedFinal.provisionalCreditYptDate, null);
   });

   it("DISABLED closes persisted open rows across all challenges on startup, retries with first disable cutoff, and absorbs 10:00-10:15 credit on re-enable", async () => {
      const persisted = new Map();
      const otherChallenge = {
         id: "chal-other",
         title: "Other Challenge",
         startAt: new Date("2026-10-05T00:00:00.000Z"),
         endAt: new Date("2026-10-12T00:00:00.000Z"),
         resultsLockedAt: null,
      };
      persisted.set("row-1015", {
         id: "row-1015",
         participantId: "p-1",
         logDate: new Date("2026-10-05T00:00:00.000Z"),
         dayNumber: 1,
         durationSeconds: 0,
         activeSessionStartedAt: new Date("2026-10-05T10:00:00.000Z"),
         lastSessionStartAt: new Date("2026-10-05T10:00:00.000Z"),
         lastCapStoppedAt: null,
         capStoppedSessionStartAt: null,
         status: "STUDYING",
         isOverride: false,
         yptSubject: "Math",
         lastYptStudyDate: "2026-10-05",
         lastYptTodaySeconds: 0,
         yptDayBaselineDate: "2026-10-05",
         yptDayBaselineSeconds: 0,
         sessionStartYptDate: "2026-10-05",
         sessionStartYptSeconds: 0,
         provisionalCreditSeconds: 0,
         provisionalCreditYptDate: null,
         participant: { challenge: otherChallenge },
      });

      let failNextUpdate = true;
      let findManyCalls = 0;
      const db = {
         dailyStudyLogV2: {
            findMany: async (args) => {
               findManyCalls++;
               const rows = Array.from(persisted.values());
               if (args?.where?.activeSessionStartedAt?.not === null) {
                  return rows.filter(
                     (r) => r.activeSessionStartedAt != null && !r.isOverride
                  );
               }
               if (args?.where?.isOverride === true) {
                  return rows.filter((r) => r.isOverride);
               }
               return rows;
            },
            update: async ({ where, data }) => {
               if (failNextUpdate) {
                  throw new Error("Transient disabled close write error");
               }
               const existing = Array.from(persisted.values()).find(
                  (r) => r.id === where.id
               );
               const updated = { ...existing, ...data };
               persisted.set(existing.id, updated);
               return updated;
            },
            upsert: async ({ where, create, update }) => {
               const key = `${where.participantId_logDate.participantId}:${where.participantId_logDate.logDate.toISOString().slice(0, 10)}`;
               const prev = persisted.get(key);
               const next = prev
                  ? { ...prev, ...update }
                  : { id: key, ...create };
               persisted.set(key, next);
               return next;
            },
         },
      };

      const coldCache = new V2SessionCache();
      const disabledFlag = {
         key: "study_logs_v2",
         enabled: false,
         rolloutMode: "DISABLED",
         targetUserIds: new Set(),
      };

      // Poll 1 (cold start, 10:15): finds open row in otherChallenge, fails update -> keeps retry pending with 10:15 cutoff
      const p1 = await ingestMembersToDailyStudyLogV2({
         challenge, // current challenge differs from otherChallenge!
         participantMap,
         members: [],
         nowUtc: new Date("2026-10-05T10:15:00.000Z"),
         flagState: disabledFlag,
         cache: coldCache,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(p1.failedWritesCount, 1);
      assert.equal(coldCache.disabledCleanConfirmed, false);
      assert.equal(
         coldCache.disabledCutoffByChallengeId.get("chal-other").toISOString(),
         "2026-10-05T10:15:00.000Z"
      );

      // Poll 2 (10:25): retries with original 10:15 cutoff (900s, NOT 1500s!) and persists provisionalCreditSeconds
      failNextUpdate = false;
      const p2 = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [],
         nowUtc: new Date("2026-10-05T10:25:00.000Z"),
         flagState: disabledFlag,
         cache: coldCache,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(p2.writesCount, 1);
      assert.equal(p2.failedWritesCount, 0);
      assert.equal(coldCache.disabledCleanConfirmed, false); // still awaits DB confirmation
      const closedRow = persisted.get("row-1015");
      assert.equal(closedRow.durationSeconds, 900);
      assert.equal(closedRow.provisionalCreditSeconds, 900);
      assert.equal(closedRow.provisionalCreditYptDate, "2026-10-05");

      // Poll 3 (10:26): DB confirms 0 open rows -> clears retry state & marks disabledCleanConfirmed
      const p3 = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [],
         nowUtc: new Date("2026-10-05T10:26:00.000Z"),
         flagState: disabledFlag,
         cache: coldCache,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(p3.writesCount, 0);
      assert.equal(coldCache.disabledCleanConfirmed, true);
      assert.equal(coldCache.disabledCutoffByChallengeId.size, 0);

      // Poll 4 (10:27): confirmed clean -> 0 additional DB queries
      const beforeSteadyCalls = findManyCalls;
      await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [],
         nowUtc: new Date("2026-10-05T10:27:00.000Z"),
         flagState: disabledFlag,
         cache: coldCache,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(findManyCalls, beforeSteadyCalls);

      // Re-enable on otherChallenge: later YPT report of 900s absorbs 10:00-10:15 without double-counting!
      const reEnabledCache = new V2SessionCache();
      const reEnableRes = await ingestMembersToDailyStudyLogV2({
         challenge: otherChallenge,
         participantMap: new Map([
            [
               "ypt-1",
               { participantId: "p-1", userId: "user-1", yptId: "ypt-1" },
            ],
         ]),
         members: [
            {
               userId: "ypt-1",
               isStudying: false,
               isPaused: false,
               sessionStartMs: null,
               todayStudyMs: 900 * 1000,
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T10:30:00.000Z"),
         flagState: {
            key: "study_logs_v2",
            enabled: true,
            rolloutMode: "GLOBAL",
            targetUserIds: new Set(),
         },
         cache: reEnabledCache,
         settings,
         db,
         log: createLoggerStub(),
      });
      assert.equal(reEnableRes.actions.NOOP, 1);
      assert.equal(reEnableRes.writesCount, 0);
      assert.equal(persisted.get("row-1015").durationSeconds, 900);
   });

   it("aborts START tx when committed resultsLockedAt is later than poll timestamp nowUtc, and skips split overflow when updateMany matches 0 rows", async () => {
      const upserts = [];
      const lockRaceDb = {
         $transaction: async (fn) => fn(lockRaceDb),
         $queryRaw: async () => [{ id: challenge.id }],
         challenge: {
            findUnique: async () => ({
               id: challenge.id,
               isDeleted: false,
               endAt: challenge.endAt,
               // Host committed lock 2s AFTER poll timestamp nowUtc (and in the past relative to wall clock)
               resultsLockedAt: new Date("2026-10-05T10:00:12.000Z"),
            }),
         },
         dailyStudyLogV2: {
            findMany: async () => [],
            upsert: async (args) => {
               upserts.push(args);
               return args;
            },
         },
      };

      const res = await ingestMembersToDailyStudyLogV2({
         challenge,
         lifecycle: { state: "ACTIVE" },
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
         flagState: {
            key: "study_logs_v2",
            enabled: true,
            rolloutMode: "GLOBAL",
            targetUserIds: new Set(),
         },
         cache: new V2SessionCache(),
         settings,
         db: lockRaceDb,
         log: createLoggerStub(),
      });
      assert.equal(res.writesCount, 0);
      assert.equal(upserts.length, 0);

      // Split flush claim: if updateMany returns count: 0, skip all overflow writes
      const overflowUpserts = [];
      const splitRaceDb = {
         $transaction: async (fn) => fn(splitRaceDb),
         dailyStudyLogV2: {
            findMany: async () => [
               {
                  id: "open-split-race",
                  participantId: "p-1",
                  logDate: new Date("2026-10-10T00:00:00.000Z"),
                  dayNumber: 6,
                  durationSeconds: 100,
                  activeSessionStartedAt: new Date("2026-10-10T23:30:00.000Z"),
                  lastSessionStartAt: new Date("2026-10-10T23:30:00.000Z"),
                  lastCapStoppedAt: null,
                  isOverride: false,
               },
            ],
            updateMany: async () => ({ count: 0 }),
            findUnique: async () => null,
            upsert: async (args) => {
               overflowUpserts.push(args);
               return args;
            },
         },
      };

      const flushed = await flushOpenV2SessionsForChallenge({
         challenge,
         settings,
         cache: new V2SessionCache(),
         db: splitRaceDb,
         log: createLoggerStub(),
      });
      assert.equal(flushed, 0);
      assert.equal(overflowUpserts.length, 0);
   });

   it("propagates safeSweepLockedOpenV2Sessions mutations and errors into ingest result for CronLog while keeping V1 independent", async () => {
      const orig = {
         auditFindMany: prisma.auditLog.findMany,
         chalFindFirst: prisma.challenge.findFirst,
         chalFindMany: prisma.challenge.findMany,
         partFindMany: prisma.challengeParticipant.findMany,
         v1FindMany: prisma.dailyStudyLog.findMany,
         v1Upsert: prisma.dailyStudyLog.upsert,
         v2FindMany: prisma.dailyStudyLogV2.findMany,
         v2Update: prisma.dailyStudyLogV2.update,
         flagFindUnique: prisma.featureFlag.findUnique,
      };

      const activeChal = {
         id: "chal-active-sweep-test",
         title: "Active Sweep Test",
         startAt: new Date("2026-10-05T00:00:00.000Z"),
         endAt: new Date("2026-10-12T00:00:00.000Z"),
         resultsLockedAt: null,
      };
      const lockedChal = {
         id: "chal-locked-sweep-test",
         title: "Locked Sweep Test",
         startAt: new Date("2026-09-28T00:00:00.000Z"),
         endAt: new Date("2026-10-05T00:00:00.000Z"),
         resultsLockedAt: new Date("2026-10-05T00:00:00.000Z"),
      };

      let sweepMode = "MUTATE";
      const createdCronLogs = [];
      const cronDb = {
         cronLog: {
            create: async ({ data }) => {
               createdCronLogs.push(data);
               return { id: `cron-${createdCronLogs.length}`, ...data };
            },
            update: async () => ({}),
         },
      };

      prisma.auditLog.findMany = async () => [];
      prisma.challenge.findFirst = async () => activeChal;
      prisma.challenge.findMany = async (args) => {
         if (args?.where?.resultsLockedAt === null) return [];
         return [activeChal];
      };
      prisma.challengeParticipant.findMany = async () => [];
      prisma.dailyStudyLog.findMany = async () => [];
      prisma.dailyStudyLog.upsert = async (args) => args;
      prisma.featureFlag.findUnique = async () => ({
         key: "study_logs_v2",
         rolloutMode: "DISABLED",
         isDeleted: false,
         targets: [],
      });
      prisma.dailyStudyLogV2.findMany = async (args) => {
         // Sweep query filters participant.challenge.resultsLockedAt
         if (args?.where?.participant?.challenge?.resultsLockedAt) {
            if (sweepMode === "ERROR") {
               throw new Error("Sweep DB query failed");
            }
            return [
               {
                  id: "sweep-open-1",
                  participantId: "p-locked-1",
                  logDate: new Date("2026-10-04T00:00:00.000Z"),
                  dayNumber: 7,
                  durationSeconds: 500,
                  activeSessionStartedAt: new Date("2026-10-04T23:30:00.000Z"),
                  lastSessionStartAt: new Date("2026-10-04T23:30:00.000Z"),
                  lastCapStoppedAt: null,
                  isOverride: false,
                  participant: { challenge: lockedChal },
               },
            ];
         }
         return [];
      };
      prisma.dailyStudyLogV2.update = async (args) => args;

      try {
         resetFeatureFlagsCache();
         const disabledFlag = {
            key: "study_logs_v2",
            enabled: false,
            rolloutMode: "DISABLED",
            targetUserIds: new Set(),
         };

         const sweepMutResult = await withCronLog(
            {
               jobName: "YPT_INGEST",
               trigger: "cron",
               onlyOnMutationOrError: true,
               shouldLogResult: (r) => Boolean(r?.hasMutations || r?.hasErrors),
            },
            () =>
               ingestGroupMembersToDailyStudyLogs(
                  "g1",
                  [],
                  new Date("2026-10-05T10:00:00.000Z"),
                  createLoggerStub(),
                  {
                     settings,
                     v2FlagState: disabledFlag,
                     v2Cache: new V2SessionCache(),
                  }
               ),
            { db: cronDb, log: createLoggerStub() }
         );
         assert.equal(sweepMutResult.v2SweepFlushedCount, 1);
         assert.equal(sweepMutResult.hasMutations, true);
         assert.equal(createdCronLogs.length, 1);
         assert.equal(createdCronLogs[0].status, "SUCCESS");

         sweepMode = "ERROR";
         const sweepErrResult = await withCronLog(
            {
               jobName: "YPT_INGEST",
               trigger: "cron",
               onlyOnMutationOrError: true,
               shouldLogResult: (r) => Boolean(r?.hasMutations || r?.hasErrors),
            },
            () =>
               ingestGroupMembersToDailyStudyLogs(
                  "g1",
                  [],
                  new Date("2026-10-05T10:01:00.000Z"),
                  createLoggerStub(),
                  {
                     settings,
                     v2FlagState: disabledFlag,
                     v2Cache: new V2SessionCache(),
                  }
               ),
            { db: cronDb, log: createLoggerStub() }
         );
         assert.equal(sweepErrResult.v2SweepErrorCount, 1);
         assert.equal(sweepErrResult.hasErrors, true);
         assert.match(sweepErrResult.errorSummary, /v2_sweep_failed:1/);
         assert.equal(createdCronLogs.length, 2);
         assert.equal(createdCronLogs[1].status, "FAILED");
      } finally {
         prisma.auditLog.findMany = orig.auditFindMany;
         prisma.challenge.findFirst = orig.chalFindFirst;
         prisma.challenge.findMany = orig.chalFindMany;
         prisma.challengeParticipant.findMany = orig.partFindMany;
         prisma.dailyStudyLog.findMany = orig.v1FindMany;
         prisma.dailyStudyLog.upsert = orig.v1Upsert;
         prisma.dailyStudyLogV2.findMany = orig.v2FindMany;
         prisma.dailyStudyLogV2.update = orig.v2Update;
         prisma.featureFlag.findUnique = orig.flagFindUnique;
         resetFeatureFlagsCache();
      }
   });

   it("queries capStoppedSessionStartAt != null on hydration and restores cap identity when polling resumes >2 days after CAP_STOP_ROLLOVER", async () => {
      const capAnchor = new Date("2026-10-05T22:00:00.000Z");
      const findManyArgs = [];
      const db = {
         dailyStudyLogV2: {
            findMany: async (args) => {
               findManyArgs.push(args);
               return [
                  {
                     id: "v2-old-cap",
                     participantId: "p-1",
                     logDate: new Date("2026-10-06T00:00:00.000Z"),
                     dayNumber: 2,
                     durationSeconds: 7200,
                     activeSessionStartedAt: null,
                     lastSessionStartAt: capAnchor,
                     lastCapStoppedAt: new Date("2026-10-07T10:00:00.000Z"),
                     capStoppedSessionStartAt: capAnchor,
                     status: "OFFLINE",
                     isOverride: false,
                     yptSubject: null,
                  },
               ];
            },
            upsert: async () => {
               throw new Error("Should not upsert when capped session resumes");
            },
         },
      };

      const cache = new V2SessionCache();
      // Polling resumes on Day 6 (Oct 10, >2 days after Oct 6 row) while YPT still holds capped sessionStartMs
      const res = await ingestMembersToDailyStudyLogV2({
         challenge,
         lifecycle: { state: "ACTIVE" },
         participantMap: new Map([
            [
               "ypt-1",
               { participantId: "p-1", userId: "user-1", yptId: "ypt-1" },
            ],
         ]),
         members: [
            {
               userId: "ypt-1",
               isStudying: true,
               isPaused: false,
               sessionStartMs: capAnchor.getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-10",
            },
         ],
         nowUtc: new Date("2026-10-10T10:00:00.000Z"),
         flagState: {
            key: "study_logs_v2",
            enabled: true,
            rolloutMode: "GLOBAL",
            targetUserIds: new Set(),
         },
         cache,
         settings,
         db,
         log: createLoggerStub(),
      });

      assert.ok(
         findManyArgs[0].where.OR.some(
            (clause) => clause?.capStoppedSessionStartAt?.not === null
         )
      );
      assert.equal(res.actions.NOOP, 1);
      assert.equal(res.writesCount, 0);
      assert.equal(
         cache.get("p-1").capStoppedSessionStartMs,
         capAnchor.getTime()
      );
   });

   it("does not close sessions on flag read failure, keeps provisional credit on MISSING_CLOSE, resumes disable-closed session from creditedThroughAt, and isolates sweep/lock errors", async () => {
      const globalFlag = {
         key: "study_logs_v2",
         enabled: true,
         rolloutMode: "GLOBAL",
         targetUserIds: new Set(),
         readFailed: false,
      };
      // 1. Flag read failure skips V2 tracking AND leaves open sessions open (no disabled cleanup)
      resetFeatureFlagsCache();
      let cleanupQueried = false;
      const failFlagDb = {
         featureFlag: {
            findUnique: async () => {
               throw new Error("Transient flag DB error");
            },
         },
         dailyStudyLogV2: {
            findMany: async () => {
               cleanupQueried = true;
               return [];
            },
         },
      };
      const flagFailRes = await ingestMembersToDailyStudyLogV2({
         challenge,
         participantMap,
         members: [],
         nowUtc: new Date("2026-10-05T10:15:00.000Z"),
         cache: new V2SessionCache(),
         settings,
         db: failFlagDb,
         log: createLoggerStub(),
      });
      assert.equal(flagFailRes.flagReadFailed, true);
      assert.equal(cleanupQueried, false);
      resetFeatureFlagsCache();

      // 2. MISSING_CLOSE preserves outstanding provisionalCreditSeconds & provisionalCreditYptDate
      const missingUpserts = [];
      const missingCache = new V2SessionCache();
      missingCache.challengeId = challenge.id;
      missingCache.set("p-1", {
         participantId: "p-1",
         userId: "user-1",
         challengeId: challenge.id,
         logDateKey: "2026-10-05",
         dayNumber: 1,
         durationSeconds: 600,
         activeSessionStartedAtMs: new Date(
            "2026-10-05T10:20:00.000Z"
         ).getTime(),
         lastSessionStartMs: new Date("2026-10-05T10:20:00.000Z").getTime(),
         lastCapStoppedAtMs: null,
         capStoppedSessionStartMs: null,
         creditedThroughAtMs: null,
         status: "STUDYING",
         isOverride: false,
         hasPersistedRow: true,
         yptSubject: "Physics",
         lastYptStudyDate: "2026-10-05",
         lastYptTodaySeconds: 0,
         yptDayBaselineDate: "2026-10-05",
         yptDayBaselineSeconds: 0,
         sessionStartYptDate: "2026-10-05",
         sessionStartYptSeconds: 0,
         provisionalCreditSeconds: 600,
         provisionalCreditYptDate: "2026-10-05",
         provisionalCreditLogDateKey: "2026-10-05",
      });
      const missingDb = {
         dailyStudyLogV2: {
            findMany: async () => [],
            upsert: async (args) => {
               missingUpserts.push(args);
               return args;
            },
         },
      };
      const missingRes = await ingestMembersToDailyStudyLogV2({
         challenge,
         lifecycle: { state: "ACTIVE" },
         participantMap: new Map([
            [
               "ypt-1",
               { participantId: "p-1", userId: "user-1", yptId: "ypt-1" },
            ],
         ]),
         members: [], // full fetch omitted p-1
         nowUtc: new Date("2026-10-05T10:25:00.000Z"),
         flagState: globalFlag,
         cache: missingCache,
         hasPartialGroupFailure: false,
         settings,
         db: missingDb,
         log: createLoggerStub(),
      });
      assert.equal(missingRes.actions.MISSING_CLOSE, 1);
      assert.equal(missingUpserts[0].update.provisionalCreditSeconds, 600);
      assert.equal(
         missingUpserts[0].update.provisionalCreditYptDate,
         "2026-10-05"
      );
      assert.equal(missingCache.get("p-1").provisionalCreditSeconds, 600);

      // 3. DISABLED close persists creditedThroughAt so reopening at 10:20 (same 10:00 session, todayStudyMs=0)
      // resumes wall-clock credit from 10:15 instead of double-counting 10:00-10:15
      const persistedDisable = new Map();
      const disableDb = {
         dailyStudyLogV2: {
            findMany: async (args) => {
               const rows = Array.from(persistedDisable.values());
               if (args?.where?.activeSessionStartedAt?.not === null) {
                  return rows.filter(
                     (r) => r.activeSessionStartedAt != null && !r.isOverride
                  );
               }
               if (args?.where?.isOverride === true) return [];
               return rows;
            },
            update: async ({ where, data }) => {
               const row = Array.from(persistedDisable.values()).find(
                  (r) => r.id === where.id
               );
               const next = { ...row, ...data };
               persistedDisable.set(row.id, next);
               return next;
            },
            upsert: async ({ where, create, update }) => {
               const key = `${where.participantId_logDate.participantId}:${where.participantId_logDate.logDate.toISOString().slice(0, 10)}`;
               const prev = persistedDisable.get(key);
               const next = prev
                  ? { ...prev, ...update }
                  : { id: key, ...create };
               persistedDisable.set(key, next);
               return next;
            },
         },
      };
      const singleMap = new Map([
         ["ypt-1", { participantId: "p-1", userId: "user-1", yptId: "ypt-1" }],
      ]);
      const dCache = new V2SessionCache();
      const t1000 = new Date("2026-10-05T10:00:00.000Z");
      await ingestMembersToDailyStudyLogV2({
         challenge,
         lifecycle: { state: "ACTIVE" },
         participantMap: singleMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: true,
               isPaused: false,
               sessionStartMs: t1000.getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T10:00:05.000Z"),
         flagState: globalFlag,
         cache: dCache,
         settings,
         db: disableDb,
         log: createLoggerStub(),
      });
      await ingestMembersToDailyStudyLogV2({
         challenge,
         lifecycle: { state: "ACTIVE" },
         participantMap: singleMap,
         members: [],
         nowUtc: new Date("2026-10-05T10:15:00.000Z"),
         flagState: {
            key: "study_logs_v2",
            enabled: false,
            rolloutMode: "DISABLED",
            targetUserIds: new Set(),
            readFailed: false,
         },
         cache: dCache,
         settings,
         db: disableDb,
         log: createLoggerStub(),
      });
      const closedAtDisable = persistedDisable.get("p-1:2026-10-05");
      assert.equal(closedAtDisable.durationSeconds, 900);
      assert.equal(
         closedAtDisable.creditedThroughAt.toISOString(),
         "2026-10-05T10:15:00.000Z"
      );

      // Re-enable at 10:20 while still studying 10:00 session (todayStudyMs=0), then END at 10:30 (todayStudyMs=0)
      const resumeCache = new V2SessionCache();
      await ingestMembersToDailyStudyLogV2({
         challenge,
         lifecycle: { state: "ACTIVE" },
         participantMap: singleMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: true,
               isPaused: false,
               sessionStartMs: t1000.getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T10:20:00.000Z"),
         flagState: globalFlag,
         cache: resumeCache,
         settings,
         db: disableDb,
         log: createLoggerStub(),
      });
      assert.equal(
         persistedDisable
            .get("p-1:2026-10-05")
            .activeSessionStartedAt.toISOString(),
         "2026-10-05T10:15:00.000Z"
      );
      await ingestMembersToDailyStudyLogV2({
         challenge,
         lifecycle: { state: "ACTIVE" },
         participantMap: singleMap,
         members: [
            {
               userId: "ypt-1",
               isStudying: false,
               isPaused: false,
               sessionStartMs: null,
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
         ],
         nowUtc: new Date("2026-10-05T10:30:00.000Z"),
         flagState: globalFlag,
         cache: resumeCache,
         settings,
         db: disableDb,
         log: createLoggerStub(),
      });
      assert.equal(
         persistedDisable.get("p-1:2026-10-05").durationSeconds,
         1800
      );

      // 4. Multi-challenge locked sweep continues after Challenge A fails and preserves Challenge B's flushedCount
      const sweepStats = { flushedCount: 0, errorCount: 0 };
      const chA = {
         id: "ch-A",
         title: "Ch A",
         startAt: new Date("2026-10-01T00:00:00.000Z"),
         endAt: new Date("2026-10-05T00:00:00.000Z"),
         resultsLockedAt: new Date("2026-10-05T00:00:00.000Z"),
      };
      const chB = {
         id: "ch-B",
         title: "Ch B",
         startAt: new Date("2026-10-01T00:00:00.000Z"),
         endAt: new Date("2026-10-05T00:00:00.000Z"),
         resultsLockedAt: new Date("2026-10-05T00:00:00.000Z"),
      };
      const multiSweepDb = {
         dailyStudyLogV2: {
            findMany: async () => [
               {
                  id: "row-chA",
                  participantId: "p-a",
                  logDate: new Date("2026-10-04T00:00:00.000Z"),
                  dayNumber: 4,
                  durationSeconds: 0,
                  activeSessionStartedAt: new Date("2026-10-04T23:00:00.000Z"),
                  lastSessionStartAt: new Date("2026-10-04T23:00:00.000Z"),
                  lastCapStoppedAt: null,
                  isOverride: false,
                  participant: { challenge: chA },
               },
               {
                  id: "row-chB",
                  participantId: "p-b",
                  logDate: new Date("2026-10-04T00:00:00.000Z"),
                  dayNumber: 4,
                  durationSeconds: 0,
                  activeSessionStartedAt: new Date("2026-10-04T23:30:00.000Z"),
                  lastSessionStartAt: new Date("2026-10-04T23:30:00.000Z"),
                  lastCapStoppedAt: null,
                  isOverride: false,
                  participant: { challenge: chB },
               },
            ],
            update: async ({ where }) => {
               if (where.id === "row-chA") {
                  throw new Error("DB error on Ch A");
               }
               return { id: where.id };
            },
         },
      };
      await flushOpenV2SessionsForLockedChallenges({
         nowUtc: new Date("2026-10-05T01:00:00.000Z"),
         settings,
         stats: sweepStats,
         cache: new V2SessionCache(),
         db: multiSweepDb,
         log: createLoggerStub(),
      });
      assert.equal(sweepStats.flushedCount, 1);
      assert.equal(sweepStats.errorCount, 1);
   });

   it("reports direct auto-lock V2 flush errors in ingest result for CronLog while keeping V1 reconciliation independent", async () => {
      const orig = {
         auditFindMany: prisma.auditLog.findMany,
         auditCreate: prisma.auditLog.create,
         chalFindFirst: prisma.challenge.findFirst,
         chalFindMany: prisma.challenge.findMany,
         chalFindUnique: prisma.challenge.findUnique,
         chalUpdateMany: prisma.challenge.updateMany,
         partFindMany: prisma.challengeParticipant.findMany,
         v1FindMany: prisma.dailyStudyLog.findMany,
         v1Upsert: prisma.dailyStudyLog.upsert,
         v2FindMany: prisma.dailyStudyLogV2.findMany,
         tx: prisma.$transaction,
      };

      const expiredChal = {
         id: "chal-direct-lock-err",
         title: "Expired Direct Lock Error",
         startAt: new Date("2026-09-28T00:00:00.000Z"),
         endAt: new Date("2026-10-05T00:00:00.000Z"),
         resultsLockedAt: null,
      };
      const fallbackActive = {
         id: "chal-fallback-active",
         title: "Fallback Active",
         startAt: new Date("2026-10-05T00:00:00.000Z"),
         endAt: new Date("2026-10-12T00:00:00.000Z"),
         resultsLockedAt: null,
      };
      let v1Reconciled = false;
      const cronRows = [];
      const cronDb = {
         cronLog: {
            create: async ({ data }) => {
               cronRows.push(data);
               return { id: "cron-direct-1", ...data };
            },
         },
      };

      prisma.auditLog.findMany = async () => [];
      prisma.auditLog.create = async (args) => args;
      prisma.challenge.findMany = async (args) => {
         if (args?.where?.resultsLockedAt === null) return [expiredChal];
         return [fallbackActive];
      };
      prisma.challenge.findFirst = async () => fallbackActive;
      prisma.challenge.updateMany = async () => ({ count: 1 });
      prisma.challenge.findUnique = async () => {
         v1Reconciled = true;
         return {
            ...expiredChal,
            teams: [],
            participants: [],
         };
      };
      prisma.challengeParticipant.findMany = async () => [];
      prisma.dailyStudyLog.findMany = async () => [];
      prisma.dailyStudyLog.upsert = async (args) => args;
      prisma.dailyStudyLogV2.findMany = async (args) => {
         if (args?.where?.participant?.challengeId === expiredChal.id) {
            throw new Error("Direct V2 lock flush query failed");
         }
         return [];
      };
      prisma.$transaction = async (fn) =>
         fn({
            challengeParticipant: { updateMany: async () => ({ count: 0 }) },
            punishmentRecord: {
               deleteMany: async () => ({ count: 0 }),
               createMany: async () => ({ count: 0 }),
            },
         });

      try {
         const disabledFlag = {
            key: "study_logs_v2",
            enabled: false,
            rolloutMode: "DISABLED",
            targetUserIds: new Set(),
            readFailed: false,
         };
         const res = await withCronLog(
            {
               jobName: "YPT_INGEST",
               trigger: "cron",
               onlyOnMutationOrError: true,
               shouldLogResult: (r) => Boolean(r?.hasMutations || r?.hasErrors),
            },
            () =>
               ingestGroupMembersToDailyStudyLogs(
                  "g1",
                  [],
                  new Date("2026-10-05T00:05:00.000Z"),
                  createLoggerStub(),
                  {
                     settings,
                     v2FlagState: disabledFlag,
                     v2Cache: new V2SessionCache(),
                  }
               ),
            { db: cronDb, log: createLoggerStub() }
         );
         assert.equal(v1Reconciled, true);
         assert.equal(res.v2LockFlushErrorCount, 1);
         assert.equal(res.hasErrors, true);
         assert.match(res.errorSummary, /v2_lock_flush_failed:1/);
         assert.equal(cronRows.length, 1);
         assert.equal(cronRows[0].status, "FAILED");
      } finally {
         prisma.auditLog.findMany = orig.auditFindMany;
         prisma.auditLog.create = orig.auditCreate;
         prisma.challenge.findFirst = orig.chalFindFirst;
         prisma.challenge.findMany = orig.chalFindMany;
         prisma.challenge.findUnique = orig.chalFindUnique;
         prisma.challenge.updateMany = orig.chalUpdateMany;
         prisma.challengeParticipant.findMany = orig.partFindMany;
         prisma.dailyStudyLog.findMany = orig.v1FindMany;
         prisma.dailyStudyLog.upsert = orig.v1Upsert;
         prisma.dailyStudyLogV2.findMany = orig.v2FindMany;
         prisma.$transaction = orig.tx;
      }
   });
});

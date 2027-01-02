import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";
import { startAnnouncementScheduler } from "../../src/announcement/scheduler.js";

const loadSettings = async () => ({
   announcementsEnabled: true,
   announcementChannelId: "123",
});

function createLoggerStub() {
   const records = [];
   const push =
      (level) =>
      (message, meta = {}) => {
         records.push({ level, message, ...meta });
      };

   return {
      records,
      info: push("info"),
      warn: push("warn"),
      error: push("error"),
      child() {
         return this;
      },
   };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("startAnnouncementScheduler", () => {
   test("returns null when disabled", () => {
      const scheduler = startAnnouncementScheduler({
         enabled: false,
         log: createLoggerStub(),
      });
      assert.equal(scheduler, null);
   });

   test("runs a tick after the interval and records it", async () => {
      mock.timers.enable({ apis: ["setTimeout"] });
      const calls = [];
      const records = [];

      try {
         const scheduler = startAnnouncementScheduler({
            enabled: true,
            tickSeconds: 30,
            clock: () => new Date("2026-12-09T12:00:00.000Z"),
            run: async (options) => {
               calls.push(options);
               return { enqueued: 1 };
            },
            record: async (meta, fn) => {
               records.push(meta);
               return fn();
            },
            deps: { db: {}, log: createLoggerStub() },
            loadSettings,
            log: createLoggerStub(),
         });

         mock.timers.tick(30_000);
         await flush();

         assert.equal(calls.length, 1);
         assert.equal(calls[0].now.toISOString(), "2026-12-09T12:00:00.000Z");
         assert.equal(records[0].jobName, "ANNOUNCEMENTS");
         scheduler.stop();
      } finally {
         mock.timers.reset();
      }
   });

   test("stop prevents a scheduled run", async () => {
      mock.timers.enable({ apis: ["setTimeout"] });
      const calls = [];

      try {
         const scheduler = startAnnouncementScheduler({
            enabled: true,
            tickSeconds: 30,
            clock: () => new Date("2026-12-09T12:00:00.000Z"),
            run: async (options) => {
               calls.push(options);
               return {};
            },
            record: async (_meta, fn) => fn(),
            loadSettings,
            log: createLoggerStub(),
         });

         scheduler.stop();
         mock.timers.tick(30_000);
         await flush();

         assert.equal(calls.length, 0);
      } finally {
         mock.timers.reset();
      }
   });

   test("a failing tick does not stop the loop", async () => {
      mock.timers.enable({ apis: ["setTimeout"] });
      let attempts = 0;

      try {
         const scheduler = startAnnouncementScheduler({
            enabled: true,
            tickSeconds: 30,
            run: async () => {
               attempts += 1;
               if (attempts === 1) throw new Error("boom");
               return {};
            },
            record: async (_meta, fn) => fn(),
            loadSettings,
            log: createLoggerStub(),
         });

         mock.timers.tick(30_000);
         await flush();
         mock.timers.tick(30_000);
         await flush();

         assert.equal(attempts, 2);
         scheduler.stop();
      } finally {
         mock.timers.reset();
      }
   });
});

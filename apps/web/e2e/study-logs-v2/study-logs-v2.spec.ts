import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import {
   E2E_PARTICIPANT_1_ID,
   E2E_PARTICIPANT_2_ID,
   getPrisma,
   resetPlatformFeedback,
} from "../support/database";
import { STORAGE_STATE } from "../support/state";

test.use({ storageState: STORAGE_STATE.dev });

const yptBotSrcRoot = path.resolve(__dirname, "../../../../apps/ypt-bot/src");

async function importYptBot(relPath: string) {
   return import(pathToFileURL(path.join(yptBotSrcRoot, relPath)).href);
}

const silentLog = {
   info: () => {},
   warn: () => {},
   error: () => {},
   child() {
      return this;
   },
};

const E2E_CHALLENGE_TITLE = "E2E StudyLogsV2 Shadow Challenge";

async function cleanupStudyLogsV2Fixtures() {
   const prisma = await getPrisma();
   await prisma.cronLog.deleteMany({});
   await prisma.auditLog.deleteMany({
      where: {
         targetEntityName: E2E_CHALLENGE_TITLE,
      },
   });
   await prisma.challenge.deleteMany({
      where: { title: E2E_CHALLENGE_TITLE },
   });
   await prisma.user.updateMany({
      where: { id: { in: [E2E_PARTICIPANT_1_ID, E2E_PARTICIPANT_2_ID] } },
      data: { yptId: null },
   });
   const flag = await prisma.featureFlag.findUnique({
      where: { key: "study_logs_v2" },
      select: { id: true },
   });
   if (flag) {
      await prisma.featureFlagTarget.deleteMany({
         where: { flagId: flag.id },
      });
      await prisma.featureFlag.update({
         where: { id: flag.id },
         data: { rolloutMode: "DISABLED" },
      });
   }
}

async function seedActiveChallengeWithYptUsers(options?: {
   startAt?: Date;
   endAt?: Date;
}) {
   const prisma = await getPrisma();
   const now = new Date();
   const startAt =
      options?.startAt ??
      new Date(
         Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
      );
   const endAt =
      options?.endAt ?? new Date(startAt.getTime() + 7 * 24 * 3600 * 1000);

   await prisma.user.update({
      where: { id: E2E_PARTICIPANT_1_ID },
      data: { yptId: "e2e-ypt-101" },
   });
   await prisma.user.update({
      where: { id: E2E_PARTICIPANT_2_ID },
      data: { yptId: "e2e-ypt-102" },
   });

   const challenge = await prisma.challenge.create({
      data: {
         title: E2E_CHALLENGE_TITLE,
         format: "SOLOS",
         startAt,
         endAt,
         participants: {
            create: [
               {
                  userId: E2E_PARTICIPANT_1_ID,
                  targetSeconds: 36000,
               },
               {
                  userId: E2E_PARTICIPANT_2_ID,
                  targetSeconds: 36000,
               },
            ],
         },
      },
      include: {
         participants: true,
      },
   });

   const p1 = challenge.participants.find(
      (p) => p.userId === E2E_PARTICIPANT_1_ID
   )!;
   const p2 = challenge.participants.find(
      (p) => p.userId === E2E_PARTICIPANT_2_ID
   )!;

   return { challenge, p1, p2, startAt, endAt };
}

test.describe("Issue #312 — study_logs_v2 feature flag & DailyStudyLogV2 E2E", () => {
   test.beforeEach(async () => {
      await resetPlatformFeedback();
      await cleanupStudyLogsV2Fixtures();
      const { resetFeatureFlagsCache } = await importYptBot(
         "config/feature-flags.js"
      );
      const { defaultV2SessionCache } = await importYptBot(
         "ingest/session-cache-v2.js"
      );
      resetFeatureFlagsCache();
      defaultV2SessionCache.clear();
   });

   test.afterEach(async () => {
      await cleanupStudyLogsV2Fixtures();
   });

   test("DEV toggles study_logs_v2 in /devboard (DISABLED -> TARGETED -> GLOBAL) and ypt-bot respects it against real Postgres", async ({
      page,
   }) => {
      const consoleErrors: string[] = [];
      page.on("pageerror", (err) => consoleErrors.push(err.message));

      const prisma = await getPrisma();
      const { challenge, p1, p2, startAt } =
         await seedActiveChallengeWithYptUsers();
      const dayStr = startAt.toISOString().slice(0, 10);

      const { ingestGroupMembersToDailyStudyLogs } = await importYptBot(
         "ingest/daily-study-log.js"
      );
      const { resetFeatureFlagsCache } = await importYptBot(
         "config/feature-flags.js"
      );
      const { defaultV2SessionCache } = await importYptBot(
         "ingest/session-cache-v2.js"
      );

      // 1. Open /devboard as DEV and verify study_logs_v2 exists and is Disabled
      await page.goto("/devboard");
      const flagRow = page.locator("tr", { hasText: "study_logs_v2" });
      await expect(flagRow).toBeVisible();
      await expect(
         flagRow.getByRole("button", { name: "Disabled" })
      ).toBeVisible();

      // 2. Switch study_logs_v2 to TARGETED and assign e2e_one
      await flagRow.getByRole("button", { name: "Targeted" }).click();
      await expect
         .poll(async () => {
            const flag = await prisma.featureFlag.findUnique({
               where: { key: "study_logs_v2" },
               select: { rolloutMode: true },
            });
            return flag?.rolloutMode;
         })
         .toBe("TARGETED");

      await flagRow.getByRole("button", { name: /0 testers/i }).click();
      const testerDialog = page.getByRole("dialog");
      await expect(testerDialog).toBeVisible();
      await testerDialog.getByPlaceholder(/search/i).fill("e2e_one");
      await expect(testerDialog.getByText("@e2e_one")).toBeVisible();
      await testerDialog
         .getByRole("button", { name: "Add Tester" })
         .first()
         .click();
      await expect(
         testerDialog.getByText("Assigned", { exact: true })
      ).toBeVisible();
      await testerDialog.getByRole("button", { name: "Done" }).click();
      await expect(
         flagRow.getByRole("button", { name: /1 testers/i })
      ).toBeVisible();

      // Confirm DB state for feature flag & target
      const flagInDb = await prisma.featureFlag.findUnique({
         where: { key: "study_logs_v2" },
         include: { targets: true },
      });
      expect(flagInDb?.rolloutMode).toBe("TARGETED");
      expect(flagInDb?.targets.map((t) => t.userId)).toEqual([
         E2E_PARTICIPANT_1_ID,
      ]);

      // 3. Run ypt-bot ingestion with BOTH users studying under TARGETED
      resetFeatureFlagsCache();
      defaultV2SessionCache.clear();
      const sessionStart = new Date(startAt.getTime() + 9 * 3600 * 1000);
      const tick1Time = new Date(sessionStart.getTime() + 30_000);

      const resTargeted = await ingestGroupMembersToDailyStudyLogs(
         "e2e-group",
         [
            {
               userId: "e2e-ypt-101",
               isStudying: true,
               isPaused: false,
               sessionStartMs: sessionStart.getTime(),
               todayStudyMs: 0,
               studyDate: dayStr,
               currentSubject: "Physics",
            },
            {
               userId: "e2e-ypt-102",
               isStudying: true,
               isPaused: false,
               sessionStartMs: sessionStart.getTime(),
               todayStudyMs: 0,
               studyDate: dayStr,
               currentSubject: "Math",
            },
         ],
         tick1Time,
         silentLog,
         {
            settings: {
               maxDailyStudySeconds: 72000,
               maxContinuousSessionSeconds: 14400,
            },
         }
      );

      expect(resTargeted.v2Enabled).toBe(true);
      expect(resTargeted.v2RolloutMode).toBe("TARGETED");
      expect(resTargeted.v2EvaluatedCount).toBe(1);
      expect(resTargeted.v2WritesCount).toBe(1);

      // V1 must have BOTH participants; V2 must ONLY have participant 1
      const v1Logs = await prisma.dailyStudyLog.findMany({
         where: { participantId: { in: [p1.id, p2.id] } },
      });
      const v2LogsAfterTargeted = await prisma.dailyStudyLogV2.findMany({
         where: { participantId: { in: [p1.id, p2.id] } },
      });

      expect(v1Logs).toHaveLength(2);
      expect(v2LogsAfterTargeted).toHaveLength(1);
      expect(v2LogsAfterTargeted[0].participantId).toBe(p1.id);
      expect(v2LogsAfterTargeted[0].status).toBe("STUDYING");
      expect(v2LogsAfterTargeted[0].dayNumber).toBe(1);
      expect(v2LogsAfterTargeted[0].activeSessionStartedAt?.toISOString()).toBe(
         sessionStart.toISOString()
      );

      // 4. Switch study_logs_v2 to GLOBAL in /devboard UI
      await flagRow.getByRole("button", { name: "Global" }).click();
      await expect
         .poll(async () => {
            const flag = await prisma.featureFlag.findUnique({
               where: { key: "study_logs_v2" },
               select: { rolloutMode: true },
            });
            return flag?.rolloutMode;
         })
         .toBe("GLOBAL");

      resetFeatureFlagsCache();
      const tick2Time = new Date(sessionStart.getTime() + 60_000);
      const resGlobal = await ingestGroupMembersToDailyStudyLogs(
         "e2e-group",
         [
            {
               userId: "e2e-ypt-101",
               isStudying: true,
               isPaused: false,
               sessionStartMs: sessionStart.getTime(),
               todayStudyMs: 0,
               studyDate: dayStr,
               currentSubject: "Physics",
            },
            {
               userId: "e2e-ypt-102",
               isStudying: true,
               isPaused: false,
               sessionStartMs: sessionStart.getTime(),
               todayStudyMs: 0,
               studyDate: dayStr,
               currentSubject: "Math",
            },
         ],
         tick2Time,
         silentLog,
         {
            settings: {
               maxDailyStudySeconds: 72000,
               maxContinuousSessionSeconds: 14400,
            },
         }
      );

      expect(resGlobal.v2RolloutMode).toBe("GLOBAL");
      expect(resGlobal.v2EvaluatedCount).toBe(2);
      // p1 was NOOP (already studying same session), p2 was START (1 write)
      expect(resGlobal.v2NoopCount).toBe(1);
      expect(resGlobal.v2WritesCount).toBe(1);

      const v2LogsAfterGlobal = await prisma.dailyStudyLogV2.findMany({
         where: { participantId: { in: [p1.id, p2.id] } },
      });
      expect(v2LogsAfterGlobal).toHaveLength(2);

      // 5. Verify challenge leaderboard UI renders cleanly in Chromium
      await page.goto(`/challenge/${challenge.id}?tab=leaderboard`);
      const leaderboardTable = page.getByRole("table");
      await expect(
         leaderboardTable.getByRole("link", { name: "e2e_one" })
      ).toBeVisible();
      await expect(
         leaderboardTable.getByRole("link", { name: "e2e_two" })
      ).toBeVisible();
      expect(consoleErrors).toEqual([]);
   });

   test("enforces CAP_STOP across DB restart hydration, atomic DAY_ROLLOVER, challenge lock flush, and mutation-only CronLog", async ({
      page,
   }) => {
      const consoleErrors: string[] = [];
      page.on("pageerror", (err) => consoleErrors.push(err.message));

      const prisma = await getPrisma();
      const startAt = new Date("2026-10-05T00:00:00.000Z");
      const endAt = new Date("2026-10-12T00:00:00.000Z");
      const { challenge, p1, p2 } = await seedActiveChallengeWithYptUsers({
         startAt,
         endAt,
      });

      await prisma.featureFlag.update({
         where: { key: "study_logs_v2" },
         data: { rolloutMode: "GLOBAL" },
      });

      const { ingestGroupMembersToDailyStudyLogs } = await importYptBot(
         "ingest/daily-study-log.js"
      );
      const { withCronLog, CRON_JOBS } = await importYptBot(
         "db/cron-log-repository.js"
      );
      const { lockExpiredChallengesAfterGrace } = await importYptBot(
         "db/challenge-repository.js"
      );
      const { V2SessionCache } = await importYptBot(
         "ingest/session-cache-v2.js"
      );
      const { resetFeatureFlagsCache } = await importYptBot(
         "config/feature-flags.js"
      );

      resetFeatureFlagsCache();
      const settings = {
         maxDailyStudySeconds: 72000,
         maxContinuousSessionSeconds: 14400, // 4h cap
      };

      const v2Cache = new V2SessionCache();
      const tStart = new Date("2026-10-05T08:00:00.000Z");

      // Tick 1: p1 starts studying, p2 offline -> mutation occurs -> 1 CronLog row written
      await withCronLog(
         {
            jobName: CRON_JOBS.YPT_INGEST,
            trigger: "interval",
            onlyOnMutationOrError: true,
            shouldLogResult: (r: { hasMutations?: boolean }) =>
               Boolean(r?.hasMutations),
         },
         () =>
            ingestGroupMembersToDailyStudyLogs(
               "e2e-group",
               [
                  {
                     userId: "e2e-ypt-101",
                     isStudying: true,
                     isPaused: false,
                     sessionStartMs: tStart.getTime(),
                     todayStudyMs: 0,
                     studyDate: "2026-10-05",
                  },
                  {
                     userId: "e2e-ypt-102",
                     isStudying: false,
                     isPaused: false,
                     todayStudyMs: 0,
                     studyDate: "2026-10-05",
                  },
               ],
               new Date("2026-10-05T08:00:30.000Z"),
               silentLog,
               { settings, v2Cache }
            ),
         { db: prisma, log: silentLog }
      );

      expect(await prisma.cronLog.count()).toBe(1);

      // Tick 2: 30m later, p1 still studying, p2 still offline -> V2 writes = 0, V1 changed = 0 (Wait: p1 V1 durationSeconds grew -> V1 changed! Let's verify V2 writes === 0)
      const rMid = await ingestGroupMembersToDailyStudyLogs(
         "e2e-group",
         [
            {
               userId: "e2e-ypt-101",
               isStudying: true,
               isPaused: false,
               sessionStartMs: tStart.getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
            {
               userId: "e2e-ypt-102",
               isStudying: false,
               isPaused: false,
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
         ],
         new Date("2026-10-05T08:30:00.000Z"),
         silentLog,
         { settings, v2Cache }
      );
      expect(rMid.v2WritesCount).toBe(0);
      expect(rMid.v2NoopCount).toBe(2);

      // Tick 3: 4h 01m later -> continuous limit exceeded -> CAP_STOP in real Postgres
      const rCap = await ingestGroupMembersToDailyStudyLogs(
         "e2e-group",
         [
            {
               userId: "e2e-ypt-101",
               isStudying: true,
               isPaused: false,
               sessionStartMs: tStart.getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-05",
            },
         ],
         new Date("2026-10-05T12:01:00.000Z"),
         silentLog,
         { settings, v2Cache }
      );
      expect(rCap.v2WritesCount).toBe(1);
      expect(rCap.v2Actions.CAP_STOP).toBe(1);

      const capRow = await prisma.dailyStudyLogV2.findUnique({
         where: {
            participantId_logDate: {
               participantId: p1.id,
               logDate: new Date("2026-10-05T00:00:00.000Z"),
            },
         },
      });
      expect(capRow?.durationSeconds).toBe(14400);
      expect(capRow?.status).toBe("CAP_STOPPED");
      expect(capRow?.activeSessionStartedAt).toBeNull();
      expect(capRow?.lastCapStoppedAt).not.toBeNull();

      // Tick 4: Simulate bot container restart with fresh empty V2SessionCache!
      // Uses production hasMutations predicate: 0 CronLog rows when both V1 and V2 are unchanged,
      // and writes a CronLog row when sessionElapsedMs advances V1 while V2 remains a NOOP.
      const restartedCache = new V2SessionCache();
      const rAfterRestart = await withCronLog(
         {
            jobName: CRON_JOBS.YPT_INGEST,
            trigger: "interval",
            onlyOnMutationOrError: true,
            shouldLogResult: (r: { hasMutations?: boolean }) =>
               Boolean(r?.hasMutations),
         },
         () =>
            ingestGroupMembersToDailyStudyLogs(
               "e2e-group",
               [
                  {
                     userId: "e2e-ypt-101",
                     isStudying: true,
                     isPaused: false,
                     sessionStartMs: tStart.getTime(),
                     todayStudyMs: 0,
                     studyDate: "2026-10-05",
                  },
               ],
               new Date("2026-10-05T12:30:00.000Z"),
               silentLog,
               { settings, v2Cache: restartedCache }
            ),
         { db: prisma, log: silentLog }
      );

      expect(rAfterRestart.v2WritesCount).toBe(0);
      expect(rAfterRestart.v2NoopCount).toBe(1);
      // Both V1 (already capped at 14400s in Tick 3) and V2 (NOOP) are unchanged -> 0 extra CronLog rows
      expect(await prisma.cronLog.count()).toBe(1);

      const rV1AdvancedOnly = await withCronLog(
         {
            jobName: CRON_JOBS.YPT_INGEST,
            trigger: "interval",
            onlyOnMutationOrError: true,
            shouldLogResult: (r: { hasMutations?: boolean }) =>
               Boolean(r?.hasMutations),
         },
         () =>
            ingestGroupMembersToDailyStudyLogs(
               "e2e-group",
               [
                  {
                     userId: "e2e-ypt-101",
                     isStudying: true,
                     isPaused: false,
                     sessionStartMs: tStart.getTime(),
                     todayStudyMs: 14500 * 1000, // advances V1 beyond 14400s while capped V2 stays NOOP
                     studyDate: "2026-10-05",
                  },
               ],
               new Date("2026-10-05T12:30:30.000Z"),
               silentLog,
               { settings, v2Cache: restartedCache }
            ),
         { db: prisma, log: silentLog }
      );

      expect(rV1AdvancedOnly.v2WritesCount).toBe(0);
      expect(rV1AdvancedOnly.v2NoopCount).toBe(1);
      expect(rV1AdvancedOnly.hasMutations).toBe(true);
      expect(await prisma.cronLog.count()).toBe(2);

      // Tick 5 & 6: Stop old session, start a new session near midnight (23:30Z), then roll over to Day 2 (00:05Z)
      await ingestGroupMembersToDailyStudyLogs(
         "e2e-group",
         [
            {
               userId: "e2e-ypt-101",
               isStudying: false,
               isPaused: false,
               todayStudyMs: 5 * 3600 * 1000,
               studyDate: "2026-10-05",
            },
         ],
         new Date("2026-10-05T13:00:00.000Z"),
         silentLog,
         { settings, v2Cache: restartedCache }
      );

      const tLate = new Date("2026-10-05T23:30:00.000Z");
      await ingestGroupMembersToDailyStudyLogs(
         "e2e-group",
         [
            {
               userId: "e2e-ypt-101",
               isStudying: true,
               isPaused: false,
               sessionStartMs: tLate.getTime(),
               todayStudyMs: 14400 * 1000,
               studyDate: "2026-10-05",
            },
         ],
         new Date("2026-10-05T23:30:20.000Z"),
         silentLog,
         { settings, v2Cache: restartedCache }
      );

      const rRollover = await ingestGroupMembersToDailyStudyLogs(
         "e2e-group",
         [
            {
               userId: "e2e-ypt-101",
               isStudying: true,
               isPaused: false,
               sessionStartMs: tLate.getTime(),
               todayStudyMs: 0,
               studyDate: "2026-10-06",
            },
         ],
         new Date("2026-10-06T00:05:00.000Z"),
         silentLog,
         { settings, v2Cache: restartedCache }
      );

      expect(rRollover.v2Actions.DAY_ROLLOVER).toBe(1);
      expect(rRollover.v2WritesCount).toBe(2);

      const day1Final = await prisma.dailyStudyLogV2.findUnique({
         where: {
            participantId_logDate: {
               participantId: p1.id,
               logDate: new Date("2026-10-05T00:00:00.000Z"),
            },
         },
      });
      const day2Open = await prisma.dailyStudyLogV2.findUnique({
         where: {
            participantId_logDate: {
               participantId: p1.id,
               logDate: new Date("2026-10-06T00:00:00.000Z"),
            },
         },
      });

      expect(day1Final?.durationSeconds).toBe(14400 + 1800);
      expect(day1Final?.activeSessionStartedAt).toBeNull();
      expect(day1Final?.status).toBe("OFFLINE");

      expect(day2Open?.dayNumber).toBe(2);
      expect(day2Open?.durationSeconds).toBe(0);
      expect(day2Open?.activeSessionStartedAt?.toISOString()).toBe(
         "2026-10-06T00:00:00.000Z"
      );
      expect(day2Open?.status).toBe("STUDYING");

      // Advance past challenge endAt -> auto-lock flushes Day 2's open session
      // Note: Day 2 opened at 2026-10-06T00:00Z with 4h continuous cap from tLate (23:30Z) -> cap at 03:30Z!
      const locked = await lockExpiredChallengesAfterGrace(
         new Date("2026-10-12T00:00:05.000Z"),
         silentLog,
         { settings }
      );
      expect(locked.some((c: { id: string }) => c.id === challenge.id)).toBe(
         true
      );

      const day2Flushed = await prisma.dailyStudyLogV2.findUnique({
         where: {
            participantId_logDate: {
               participantId: p1.id,
               logDate: new Date("2026-10-06T00:00:00.000Z"),
            },
         },
      });
      expect(day2Flushed?.activeSessionStartedAt).toBeNull();
      // 3h 30m remaining of the 4h continuous cap from 23:30Z -> 12600s
      expect(day2Flushed?.durationSeconds).toBe(12600);
      expect(day2Flushed?.status).toBe("CAP_STOPPED");

      // Finally verify /devboard?tab=cron-logs renders our real CronLog row and detail sheet cleanly in Chromium
      await page.goto("/devboard?tab=cron-logs");
      const openRunButton = page
         .getByRole("button", { name: /^Open run / })
         .first();
      await expect(openRunButton).toBeVisible();
      await openRunButton.click();
      await expect(page.getByText(/v2WritesCount/i)).toBeVisible();
      expect(consoleErrors).toEqual([]);
   });
});

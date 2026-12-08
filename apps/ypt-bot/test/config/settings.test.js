import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
   getEffectiveSettings,
   mergeSettingsRow,
} from "../../src/config/settings.js";
import { resolveConfig } from "../../src/backup/config.js";

const BASE_ENV = {
   YPT_GROUP_IDS: ["111", "222"],
   POLL_INTERVAL_IDLE_SEC: 45,
   CRON_LOG_RETENTION_DAYS: 21,
   DATABASE_BACKUP_ENABLED: true,
   DATABASE_BACKUP_CATCH_UP: false,
   DATABASE_BACKUP_RETENTION_DAYS: 14,
   DATABASE_BACKUP_PREFIX: "env-backups",
   DATABASE_BACKUP_SCHEMAS: "public",
   DIRECT_URL: "postgresql://postgres:secret@db.example.com:5432/postgres",
   SUPABASE_URL: "https://example.supabase.co",
   SUPABASE_SERVICE_ROLE_KEY: "key",
   SUPABASE_BACKUP_BUCKET: "bucket",
   PG_DUMP_BIN: "pg_dump",
   PG_RESTORE_BIN: "pg_restore",
   PG_PSQL_BIN: "psql",
};

describe("mergeSettingsRow", () => {
   test("inherits env and hardcoded defaults when row is null", () => {
      const resolved = mergeSettingsRow(null, BASE_ENV);
      assert.deepStrictEqual(resolved.yptGroupIds, ["111", "222"]);
      assert.strictEqual(resolved.ingestEnabled, true);
      assert.strictEqual(resolved.pollIntervalSeconds, 45);
      assert.strictEqual(resolved.maxCountedDailyStudySeconds, 50400);
      assert.strictEqual(resolved.maxDailyStudySeconds, 72000);
      assert.strictEqual(resolved.maxContinuousSessionSeconds, 14400);
      assert.strictEqual(resolved.capChallengeHoursAtTarget, true);
      assert.strictEqual(resolved.cronLogRetentionDays, 21);
      assert.strictEqual(resolved.backupEnabled, true);
      assert.strictEqual(resolved.backupCatchUpEnabled, false);
      assert.strictEqual(resolved.backupCatchUpDelaySeconds, 60);
      assert.strictEqual(resolved.backupRetentionDays, 14);
      assert.strictEqual(resolved.backupPrefix, "env-backups");
   });

   test("DB non-null fields override env and hardcoded defaults", () => {
      const resolved = mergeSettingsRow(
         {
            ingestEnabled: false,
            yptGroupIds: [" 999 ", "888", "999", ""],
            pollIntervalSeconds: 15,
            maxCountedDailyStudySeconds: 43200,
            maxDailyStudySeconds: 64800,
            maxContinuousSessionSeconds: 7200,
            capChallengeHoursAtTarget: false,
            cronLogRetentionDays: 7,
            backupEnabled: false,
            backupCatchUpEnabled: true,
            backupCatchUpDelaySeconds: 120,
            backupRetentionDays: 60,
            backupPrefix: "prod-dumps",
         },
         BASE_ENV
      );

      assert.strictEqual(resolved.ingestEnabled, false);
      assert.deepStrictEqual(resolved.yptGroupIds, ["999", "888"]);
      assert.strictEqual(resolved.pollIntervalSeconds, 15);
      assert.strictEqual(resolved.maxCountedDailyStudySeconds, 43200);
      assert.strictEqual(resolved.maxDailyStudySeconds, 64800);
      assert.strictEqual(resolved.maxContinuousSessionSeconds, 7200);
      assert.strictEqual(resolved.capChallengeHoursAtTarget, false);
      assert.strictEqual(resolved.cronLogRetentionDays, 7);
      assert.strictEqual(resolved.backupEnabled, false);
      assert.strictEqual(resolved.backupCatchUpEnabled, true);
      assert.strictEqual(resolved.backupCatchUpDelaySeconds, 120);
      assert.strictEqual(resolved.backupRetentionDays, 60);
      assert.strictEqual(resolved.backupPrefix, "prod-dumps");
   });

   test("explicit empty array in DB overrides env YPT_GROUP_IDS", () => {
      const resolved = mergeSettingsRow({ yptGroupIds: [] }, BASE_ENV);
      assert.deepStrictEqual(resolved.yptGroupIds, []);
   });

   test("clamps maxCountedDailyStudySeconds to never exceed maxDailyStudySeconds", () => {
      const resolved = mergeSettingsRow(
         {
            maxCountedDailyStudySeconds: 75000,
            maxDailyStudySeconds: 60000,
         },
         BASE_ENV
      );
      assert.strictEqual(resolved.maxDailyStudySeconds, 60000);
      assert.strictEqual(resolved.maxCountedDailyStudySeconds, 60000);
   });
});

describe("getEffectiveSettings", () => {
   test("reads settings row from DB and resolves backup config", async () => {
      const db = {
         yptCronSettings: {
            findUnique: async () => ({
               id: "default",
               pollIntervalSeconds: 12,
               backupPrefix: "db-prefix",
               backupRetentionDays: 90,
            }),
         },
      };

      const settings = await getEffectiveSettings({ db, env: BASE_ENV });
      assert.strictEqual(settings.pollIntervalSeconds, 12);
      assert.strictEqual(settings.backupPrefix, "db-prefix");

      const backupConfig = resolveConfig({}, settings);
      assert.strictEqual(backupConfig.prefix, "db-prefix");
      assert.strictEqual(backupConfig.retentionDays, 90);
      assert.strictEqual(backupConfig.schemas, "public");
   });

   test("falls back safely to env/defaults if DB query fails", async () => {
      const warnings = [];
      const db = {
         yptCronSettings: {
            findUnique: async () => {
               throw new Error("DB connection failed");
            },
         },
      };
      const log = {
         warn: (msg, meta) => warnings.push({ msg, meta }),
      };

      const settings = await getEffectiveSettings({ db, env: BASE_ENV, log });
      assert.strictEqual(settings.pollIntervalSeconds, 45);
      assert.deepStrictEqual(settings.yptGroupIds, ["111", "222"]);
      assert.strictEqual(warnings.length, 1);
   });
});

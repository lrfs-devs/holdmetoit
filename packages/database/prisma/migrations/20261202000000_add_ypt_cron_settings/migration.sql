-- DB-backed runtime settings overrides for ypt-bot cron jobs and daily study limits.
-- NULL values inherit from environment variables or code defaults.

CREATE TABLE "YptCronSettings" (
    "id" VARCHAR(32) NOT NULL DEFAULT 'default',
    "ingestEnabled" BOOLEAN,
    "yptGroupIds" JSONB,
    "pollIntervalSeconds" INTEGER,
    "maxCountedDailyStudySeconds" INTEGER,
    "maxDailyStudySeconds" INTEGER,
    "maxContinuousSessionSeconds" INTEGER,
    "cronLogRetentionDays" INTEGER,
    "backupEnabled" BOOLEAN,
    "backupCatchUpEnabled" BOOLEAN,
    "backupCatchUpDelaySeconds" INTEGER,
    "backupRetentionDays" INTEGER,
    "backupPrefix" VARCHAR(128),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "YptCronSettings_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "YptCronSettings"
    ADD CONSTRAINT "YptCronSettings_updatedById_fkey"
    FOREIGN KEY ("updatedById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

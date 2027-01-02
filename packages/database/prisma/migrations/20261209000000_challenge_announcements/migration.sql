-- Challenge announcements: admin-managed templates, scheduling config, and a
-- delivery outbox consumed by the Tasker bot.
-- 1. YptCronSettings gains announcement toggles/channel fallback.
-- 2. AnnouncementKind / AnnouncementStatus enums.
-- 3. AnnouncementTemplate (global default or per-challenge override).
-- 4. AnnouncementSchedule (single "default" row, offsets per event kind).
-- 5. AnnouncementOutbox (idempotent enqueue + lease-based claim).

ALTER TABLE "YptCronSettings"
  ADD COLUMN "announcementsEnabled" BOOLEAN,
  ADD COLUMN "announcementChannelId" VARCHAR(32);

CREATE TYPE "AnnouncementKind" AS ENUM ('CHALLENGE_CREATED', 'TEAM_FORMATION_DONE', 'CHALLENGE_STARTED', 'CHALLENGE_ENDED');

CREATE TYPE "AnnouncementStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

CREATE TABLE "AnnouncementTemplate" (
    "id" TEXT NOT NULL,
    "kind" "AnnouncementKind" NOT NULL,
    "format" "ChallengeFormat",
    "challengeId" VARCHAR(64),
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "channelId" VARCHAR(32),
    "title" VARCHAR(256) NOT NULL,
    "body" TEXT NOT NULL,
    "color" VARCHAR(16),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnnouncementTemplate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AnnouncementTemplate_kind_challengeId_format_key"
  ON "AnnouncementTemplate"("kind", "challengeId", "format");

CREATE INDEX "AnnouncementTemplate_kind_idx"
  ON "AnnouncementTemplate"("kind");

CREATE TABLE "AnnouncementSchedule" (
    "id" VARCHAR(32) NOT NULL DEFAULT 'default',
    "createdLeadSec" INTEGER,
    "teamFormationSec" INTEGER,
    "startedOffsetSec" INTEGER,
    "endedOffsetSec" INTEGER,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnnouncementSchedule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AnnouncementOutbox" (
    "id" TEXT NOT NULL,
    "kind" "AnnouncementKind" NOT NULL,
    "dedupeKey" VARCHAR(128) NOT NULL,
    "challengeId" VARCHAR(64),
    "channelId" VARCHAR(32) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "AnnouncementStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "claimedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "messageId" VARCHAR(32),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnnouncementOutbox_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AnnouncementOutbox_dedupeKey_key"
  ON "AnnouncementOutbox"("dedupeKey");

CREATE INDEX "AnnouncementOutbox_status_createdAt_idx"
  ON "AnnouncementOutbox"("status", "createdAt");

CREATE INDEX "AnnouncementOutbox_challengeId_kind_idx"
  ON "AnnouncementOutbox"("challengeId", "kind");

-- Optional editor attribution (mirrors YptCronSettings.updatedById).
ALTER TABLE "AnnouncementTemplate"
  ADD CONSTRAINT "AnnouncementTemplate_updatedById_fkey"
  FOREIGN KEY ("updatedById") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AnnouncementSchedule"
  ADD CONSTRAINT "AnnouncementSchedule_updatedById_fkey"
  FOREIGN KEY ("updatedById") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

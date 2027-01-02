-- Announcement v2: enrollment reminder kind, rich placeholder settings,
-- team Discord roles, multi-part outbox tracking.

-- 1. New announcement kind
ALTER TYPE "AnnouncementKind" ADD VALUE 'ENROLLMENT_REMINDER';

-- 2. Team Discord role mapping (used by {teamMentions} / {TEAM_N_ROLE})
ALTER TABLE "Team" ADD COLUMN "discordRoleId" VARCHAR(32);

-- 3. Platform settings: reminder lead time and SOLOS minimum weekly hours
ALTER TABLE "YptCronSettings"
  ADD COLUMN "enrollmentReminderLeadHours" INTEGER,
  ADD COLUMN "soloMinWeeklyHours" INTEGER;

-- 4. Singleton announcement settings (role mentions)
CREATE TABLE "AnnouncementSettings" (
    "id" VARCHAR(32) NOT NULL DEFAULT 'default',
    "pingRoleId" VARCHAR(32),
    "participantRoleId" VARCHAR(32),
    "rewardRoleId" VARCHAR(32),
    "winnerRoleId" VARCHAR(32),
    "loserRoleId" VARCHAR(32),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnnouncementSettings_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "AnnouncementSettings"
  ADD CONSTRAINT "AnnouncementSettings_updatedById_fkey"
  FOREIGN KEY ("updatedById") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- 5. Multi-part delivery tracking on outbox
ALTER TABLE "AnnouncementOutbox"
  ADD COLUMN "sentParts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "messageIds" JSONB;

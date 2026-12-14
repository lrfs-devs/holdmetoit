-- CreateTable: DailyStudyLogV2 (GH #312 experimental session-anchor study logs)
CREATE TABLE "DailyStudyLogV2" (
    "id" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "logDate" DATE NOT NULL,
    "dayNumber" INTEGER NOT NULL,
    "durationSeconds" INTEGER NOT NULL DEFAULT 0,
    "activeSessionStartedAt" TIMESTAMP(3),
    "lastSessionStartAt" TIMESTAMP(3),
    "lastCapStoppedAt" TIMESTAMP(3),
    "status" TEXT,
    "isLeave" BOOLEAN NOT NULL DEFAULT false,
    "isOverride" BOOLEAN NOT NULL DEFAULT false,
    "overrideById" TEXT,
    "overrideReason" TEXT,
    "source" VARCHAR(32) NOT NULL DEFAULT 'YPT_BOT_V2',
    "externalActivityId" VARCHAR(128),
    "yptSubject" VARCHAR(128),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyStudyLogV2_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DailyStudyLogV2_participantId_logDate_key" ON "DailyStudyLogV2"("participantId", "logDate");

-- CreateIndex
CREATE INDEX "DailyStudyLogV2_participantId_idx" ON "DailyStudyLogV2"("participantId");

-- CreateIndex
CREATE INDEX "DailyStudyLogV2_logDate_idx" ON "DailyStudyLogV2"("logDate");

-- CreateIndex
CREATE INDEX "DailyStudyLogV2_activeSessionStartedAt_idx" ON "DailyStudyLogV2"("activeSessionStartedAt");

-- AddForeignKey
ALTER TABLE "DailyStudyLogV2" ADD CONSTRAINT "DailyStudyLogV2_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "ChallengeParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyStudyLogV2" ADD CONSTRAINT "DailyStudyLogV2_overrideById_fkey" FOREIGN KEY ("overrideById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

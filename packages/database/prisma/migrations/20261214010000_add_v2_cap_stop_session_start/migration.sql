-- AlterTable: Persist capped session start identity across bot restarts (GH #312)
ALTER TABLE "DailyStudyLogV2"
ADD COLUMN "capStoppedSessionStartAt" TIMESTAMP(3);

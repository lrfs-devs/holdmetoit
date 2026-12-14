-- AlterTable: Persist credited-through cutoff when a session is closed by DISABLED rollout (GH #312)
ALTER TABLE "DailyStudyLogV2"
ADD COLUMN "creditedThroughAt" TIMESTAMP(3);

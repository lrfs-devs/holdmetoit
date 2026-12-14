-- AlterTable: Persist END provisional wall-clock credit across bot restarts (GH #312)
ALTER TABLE "DailyStudyLogV2"
ADD COLUMN "provisionalCreditSeconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "provisionalCreditYptDate" VARCHAR(16);

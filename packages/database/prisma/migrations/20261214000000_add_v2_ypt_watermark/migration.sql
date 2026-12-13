-- AlterTable: Persist YPT watermark fields on DailyStudyLogV2 across bot restarts (GH #312)
ALTER TABLE "DailyStudyLogV2"
ADD COLUMN "lastYptStudyDate" VARCHAR(16),
ADD COLUMN "lastYptTodaySeconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "yptDayBaselineDate" VARCHAR(16),
ADD COLUMN "yptDayBaselineSeconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "sessionStartYptDate" VARCHAR(16),
ADD COLUMN "sessionStartYptSeconds" INTEGER NOT NULL DEFAULT 0;

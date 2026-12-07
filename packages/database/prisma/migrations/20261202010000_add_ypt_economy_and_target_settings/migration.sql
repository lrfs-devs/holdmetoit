-- AlterTable
ALTER TABLE "YptCronSettings"
ADD COLUMN "coinSecondsPerCoin" INTEGER,
ADD COLUMN "minWeeklyTargetSeconds" INTEGER,
ADD COLUMN "maxWeeklyTargetSeconds" INTEGER;

-- AlterTable
ALTER TABLE "Challenge"
ADD COLUMN "lockedCapChallengeHoursAtTarget" BOOLEAN;

-- AlterTable
ALTER TABLE "YptCronSettings"
ADD COLUMN "capChallengeHoursAtTarget" BOOLEAN;

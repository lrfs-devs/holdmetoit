-- AlterTable
-- Runtime admin override for the yearly Wrapped disclosure instant.
-- NULL inherits the published edition's own releaseAt schedule.
ALTER TABLE "YptCronSettings"
ADD COLUMN "wrappedDisclosureAt" TIMESTAMP(3);

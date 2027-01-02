-- Removes the enrollment reminder announcement feature completely:
-- 1) deletes reminder templates and outbox rows, 2) drops the reminder lead
-- setting, and 3) recreates AnnouncementKind without ENROLLMENT_REMINDER.

DELETE FROM "AnnouncementOutbox" WHERE "kind" = 'ENROLLMENT_REMINDER';
DELETE FROM "AnnouncementTemplate" WHERE "kind" = 'ENROLLMENT_REMINDER';

ALTER TABLE "YptCronSettings"
  DROP COLUMN IF EXISTS "enrollmentReminderLeadHours";

ALTER TYPE "AnnouncementKind" RENAME TO "AnnouncementKind_old";
CREATE TYPE "AnnouncementKind" AS ENUM ('CHALLENGE_CREATED', 'TEAM_FORMATION_DONE', 'CHALLENGE_STARTED', 'CHALLENGE_ENDED');

ALTER TABLE "AnnouncementTemplate"
  ALTER COLUMN "kind" TYPE "AnnouncementKind"
  USING ("kind"::text::"AnnouncementKind");

ALTER TABLE "AnnouncementOutbox"
  ALTER COLUMN "kind" TYPE "AnnouncementKind"
  USING ("kind"::text::"AnnouncementKind");

DROP TYPE "AnnouncementKind_old";

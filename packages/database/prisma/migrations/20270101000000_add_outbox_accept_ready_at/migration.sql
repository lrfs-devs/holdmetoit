-- Adds a cooldown/acceptance gate for admin-confirmed team formation announcements.
ALTER TABLE "AnnouncementOutbox" ADD COLUMN "acceptReadyAt" TIMESTAMP(3);

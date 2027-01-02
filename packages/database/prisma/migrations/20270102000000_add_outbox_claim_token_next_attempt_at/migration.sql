-- Adds claim fencing and retry backoff eligibility for the Tasker dispatcher.
ALTER TABLE "AnnouncementOutbox" ADD COLUMN "claimToken" VARCHAR(64),
ADD COLUMN "nextAttemptAt" TIMESTAMP(3);

CREATE INDEX "AnnouncementOutbox_status_nextAttemptAt_createdAt_idx" ON "AnnouncementOutbox"("status", "nextAttemptAt", "createdAt");

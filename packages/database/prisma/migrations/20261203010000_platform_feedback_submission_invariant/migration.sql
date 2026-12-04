-- Normalize any legacy row that managed to set both timestamps.
UPDATE "PlatformFeedbackResponse"
SET "dismissedAt" = NULL
WHERE "submittedAt" IS NOT NULL AND "dismissedAt" IS NOT NULL;

-- A submitted response can never retain a dismissal.
-- Prisma cannot express CHECK constraints in the datamodel, so this lives in SQL.
ALTER TABLE "PlatformFeedbackResponse"
ADD CONSTRAINT "PlatformFeedbackResponse_submitted_clears_dismissed"
CHECK ("submittedAt" IS NULL OR "dismissedAt" IS NULL);

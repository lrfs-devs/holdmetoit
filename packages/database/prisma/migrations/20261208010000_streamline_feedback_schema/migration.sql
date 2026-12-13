-- Streamline Platform & Challenge Feedback schema:
-- 1. Add PlatformFeedbackKind (PLATFORM | CHALLENGE) and RATING question type.
-- 2. Scope PlatformFeedbackResponse per challenge via nullable challengeId + scopeKey.
-- 3. Soft-delete mandatory_feedback_v1 feature flag (replaced by form.isStrict).

CREATE TYPE "PlatformFeedbackKind" AS ENUM ('PLATFORM', 'CHALLENGE');

ALTER TYPE "PlatformFeedbackQuestionType" ADD VALUE 'RATING';

ALTER TABLE "PlatformFeedbackForm"
  ADD COLUMN "kind" "PlatformFeedbackKind" NOT NULL DEFAULT 'PLATFORM';

CREATE INDEX "PlatformFeedbackForm_kind_status_createdAt_idx"
  ON "PlatformFeedbackForm"("kind", "status", "createdAt");

ALTER TABLE "PlatformFeedbackResponse"
  ADD COLUMN "challengeId" TEXT,
  ADD COLUMN "scopeKey" TEXT NOT NULL DEFAULT 'PLATFORM';

DROP INDEX "PlatformFeedbackResponse_formId_userId_key";

CREATE UNIQUE INDEX "PlatformFeedbackResponse_formId_userId_scopeKey_key"
  ON "PlatformFeedbackResponse"("formId", "userId", "scopeKey");

CREATE INDEX "PlatformFeedbackResponse_challengeId_submittedAt_idx"
  ON "PlatformFeedbackResponse"("challengeId", "submittedAt");

ALTER TABLE "PlatformFeedbackResponse"
  ADD CONSTRAINT "PlatformFeedbackResponse_challengeId_fkey"
  FOREIGN KEY ("challengeId") REFERENCES "Challenge"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PlatformFeedbackResponse"
  ADD CONSTRAINT "PlatformFeedbackResponse_scopeKey_check"
  CHECK (
    ("challengeId" IS NULL AND "scopeKey" = 'PLATFORM')
    OR ("challengeId" IS NOT NULL AND "scopeKey" = "challengeId")
  );

UPDATE "FeatureFlag"
SET
  "isDeleted" = true,
  "deletedAt" = COALESCE("deletedAt", NOW()),
  "updatedAt" = NOW()
WHERE
  "key" = 'mandatory_feedback_v1'
  AND "isDeleted" = false;

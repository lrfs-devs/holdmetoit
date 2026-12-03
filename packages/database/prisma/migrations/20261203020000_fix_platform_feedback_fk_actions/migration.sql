-- Reconcile platform feedback FK actions with the Prisma datamodel.
-- These constraints were originally provisioned outside migrations with
-- NO ACTION, which blocked deleting a form once it had questions.

ALTER TABLE "PlatformFeedbackQuestion"
  DROP CONSTRAINT IF EXISTS "PlatformFeedbackQuestion_formId_fkey",
  ADD CONSTRAINT "PlatformFeedbackQuestion_formId_fkey"
    FOREIGN KEY ("formId") REFERENCES "PlatformFeedbackForm"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PlatformFeedbackResponse"
  DROP CONSTRAINT IF EXISTS "PlatformFeedbackResponse_formId_fkey",
  ADD CONSTRAINT "PlatformFeedbackResponse_formId_fkey"
    FOREIGN KEY ("formId") REFERENCES "PlatformFeedbackForm"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PlatformFeedbackResponse"
  DROP CONSTRAINT IF EXISTS "PlatformFeedbackResponse_userId_fkey",
  ADD CONSTRAINT "PlatformFeedbackResponse_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PlatformFeedbackAnswer"
  DROP CONSTRAINT IF EXISTS "PlatformFeedbackAnswer_responseId_fkey",
  ADD CONSTRAINT "PlatformFeedbackAnswer_responseId_fkey"
    FOREIGN KEY ("responseId") REFERENCES "PlatformFeedbackResponse"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PlatformFeedbackAnswer"
  DROP CONSTRAINT IF EXISTS "PlatformFeedbackAnswer_questionId_fkey",
  ADD CONSTRAINT "PlatformFeedbackAnswer_questionId_fkey"
    FOREIGN KEY ("questionId") REFERENCES "PlatformFeedbackQuestion"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PlatformFeedbackForm"
  DROP CONSTRAINT IF EXISTS "PlatformFeedbackForm_createdById_fkey",
  ADD CONSTRAINT "PlatformFeedbackForm_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

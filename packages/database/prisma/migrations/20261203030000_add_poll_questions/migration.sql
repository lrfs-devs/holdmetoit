-- Single-choice poll questions: question type, ordered options, and answer optionId.

CREATE TYPE "PlatformFeedbackQuestionType" AS ENUM ('TEXT', 'CHOICE');

ALTER TABLE "PlatformFeedbackQuestion"
  ADD COLUMN "type" "PlatformFeedbackQuestionType" NOT NULL DEFAULT 'TEXT';

CREATE TABLE "PlatformFeedbackOption" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformFeedbackOption_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PlatformFeedbackOption_questionId_sortOrder_idx" ON "PlatformFeedbackOption"("questionId", "sortOrder");
CREATE UNIQUE INDEX "PlatformFeedbackOption_questionId_label_key" ON "PlatformFeedbackOption"("questionId", "label");

ALTER TABLE "PlatformFeedbackAnswer" ADD COLUMN "optionId" TEXT,
ALTER COLUMN "value" DROP NOT NULL;

CREATE INDEX "PlatformFeedbackAnswer_optionId_idx" ON "PlatformFeedbackAnswer"("optionId");

ALTER TABLE "PlatformFeedbackOption"
  ADD CONSTRAINT "PlatformFeedbackOption_questionId_fkey"
  FOREIGN KEY ("questionId") REFERENCES "PlatformFeedbackQuestion"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PlatformFeedbackAnswer"
  ADD CONSTRAINT "PlatformFeedbackAnswer_optionId_fkey"
  FOREIGN KEY ("optionId") REFERENCES "PlatformFeedbackOption"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Exactly one of text value or poll option. Prisma cannot express CHECK constraints.
ALTER TABLE "PlatformFeedbackAnswer"
  ADD CONSTRAINT "PlatformFeedbackAnswer_value_xor_option"
  CHECK (("optionId" IS NULL) <> ("value" IS NULL));

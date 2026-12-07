-- CreateEnum
CREATE TYPE "PlatformFeedbackStatus" AS ENUM ('DRAFT', 'ACTIVE', 'CLOSED');

-- CreateTable
CREATE TABLE "PlatformFeedbackForm" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "isStrict" BOOLEAN NOT NULL DEFAULT false,
    "status" "PlatformFeedbackStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformFeedbackForm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformFeedbackQuestion" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PlatformFeedbackQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformFeedbackResponse" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dismissedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformFeedbackResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformFeedbackAnswer" (
    "id" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformFeedbackAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlatformFeedbackForm_status_createdAt_idx" ON "PlatformFeedbackForm"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PlatformFeedbackQuestion_formId_sortOrder_idx" ON "PlatformFeedbackQuestion"("formId", "sortOrder");

-- CreateIndex
CREATE INDEX "PlatformFeedbackResponse_formId_submittedAt_idx" ON "PlatformFeedbackResponse"("formId", "submittedAt");

-- CreateIndex
CREATE INDEX "PlatformFeedbackResponse_userId_idx" ON "PlatformFeedbackResponse"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformFeedbackResponse_formId_userId_key" ON "PlatformFeedbackResponse"("formId", "userId");

-- CreateIndex
CREATE INDEX "PlatformFeedbackAnswer_questionId_idx" ON "PlatformFeedbackAnswer"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformFeedbackAnswer_responseId_questionId_key" ON "PlatformFeedbackAnswer"("responseId", "questionId");

-- AddForeignKey
ALTER TABLE "PlatformFeedbackForm" ADD CONSTRAINT "PlatformFeedbackForm_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformFeedbackQuestion" ADD CONSTRAINT "PlatformFeedbackQuestion_formId_fkey" FOREIGN KEY ("formId") REFERENCES "PlatformFeedbackForm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformFeedbackResponse" ADD CONSTRAINT "PlatformFeedbackResponse_formId_fkey" FOREIGN KEY ("formId") REFERENCES "PlatformFeedbackForm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformFeedbackResponse" ADD CONSTRAINT "PlatformFeedbackResponse_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformFeedbackAnswer" ADD CONSTRAINT "PlatformFeedbackAnswer_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "PlatformFeedbackResponse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformFeedbackAnswer" ADD CONSTRAINT "PlatformFeedbackAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "PlatformFeedbackQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

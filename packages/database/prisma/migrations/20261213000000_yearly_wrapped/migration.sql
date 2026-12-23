-- CreateEnum
CREATE TYPE "WrappedEditionState" AS ENUM ('DRAFT', 'VALIDATED', 'PUBLISHED', 'SUPERSEDED');

-- CreateTable
CREATE TABLE "YearlyWrappedEdition" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "state" "WrappedEditionState" NOT NULL DEFAULT 'DRAFT',
    "sourceRef" TEXT NOT NULL,
    "sourceAsOf" TIMESTAMP(3) NOT NULL,
    "sourceDigest" TEXT NOT NULL,
    "coverageStart" DATE NOT NULL,
    "through" DATE NOT NULL,
    "zone" TEXT NOT NULL,
    "releaseAt" TIMESTAMP(3) NOT NULL,
    "homeUntil" TIMESTAMP(3) NOT NULL,
    "dailyCapSeconds" INTEGER NOT NULL,
    "rulesVersion" INTEGER NOT NULL,
    "templateVersion" INTEGER NOT NULL,
    "community" JSONB NOT NULL,
    "expectedCount" INTEGER NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "YearlyWrappedEdition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "YearlyWrappedSnapshot" (
    "editionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "facts" JSONB NOT NULL,

    CONSTRAINT "YearlyWrappedSnapshot_pkey" PRIMARY KEY ("editionId","userId")
);

-- CreateTable
CREATE TABLE "YearlyWrappedPeer" (
    "editionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "peerId" TEXT,
    "sharedEventKeys" TEXT[] NOT NULL,

    CONSTRAINT "YearlyWrappedPeer_pkey" PRIMARY KEY ("editionId","userId","position")
);

-- CreateTable
CREATE TABLE "YearlyWrappedDismissal" (
    "userId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "dismissedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "YearlyWrappedDismissal_pkey" PRIMARY KEY ("userId","year")
);

-- CreateIndex
CREATE INDEX "YearlyWrappedEdition_state_year_idx" ON "YearlyWrappedEdition"("state", "year");

-- CreateIndex
CREATE UNIQUE INDEX "YearlyWrappedEdition_year_revision_key" ON "YearlyWrappedEdition"("year", "revision");

CREATE UNIQUE INDEX "YearlyWrappedEdition_current" ON "YearlyWrappedEdition"("year") WHERE "state" = 'PUBLISHED';

ALTER TABLE "YearlyWrappedEdition" ADD CONSTRAINT "YearlyWrappedEdition_bounds" CHECK (
    "revision" > 0 AND "expectedCount" > 0 AND "dailyCapSeconds" BETWEEN 1 AND 86400
    AND EXTRACT(YEAR FROM "coverageStart") = "year" AND EXTRACT(YEAR FROM "through") = "year"
    AND "coverageStart" <= "through" AND "through" + 1 <= "releaseAt" AND "releaseAt" < "homeUntil"
    AND "through" + 1 <= "sourceAsOf"
    AND ("state" IN ('PUBLISHED','SUPERSEDED')) = ("publishedAt" IS NOT NULL)
);

-- CreateIndex
CREATE INDEX "YearlyWrappedSnapshot_userId_editionId_idx" ON "YearlyWrappedSnapshot"("userId", "editionId");

-- CreateIndex
CREATE INDEX "YearlyWrappedPeer_peerId_idx" ON "YearlyWrappedPeer"("peerId");

-- AddForeignKey
ALTER TABLE "YearlyWrappedSnapshot" ADD CONSTRAINT "YearlyWrappedSnapshot_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "YearlyWrappedEdition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YearlyWrappedSnapshot" ADD CONSTRAINT "YearlyWrappedSnapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YearlyWrappedPeer" ADD CONSTRAINT "YearlyWrappedPeer_editionId_userId_fkey" FOREIGN KEY ("editionId", "userId") REFERENCES "YearlyWrappedSnapshot"("editionId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YearlyWrappedPeer" ADD CONSTRAINT "YearlyWrappedPeer_peerId_fkey" FOREIGN KEY ("peerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YearlyWrappedDismissal" ADD CONSTRAINT "YearlyWrappedDismissal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

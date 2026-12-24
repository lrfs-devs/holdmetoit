-- TEAM_VS_TEAM challenge (two single-member teams) when accepted.

CREATE TYPE "DuelStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED');

CREATE TABLE "Duel" (
    "id" TEXT NOT NULL,
    "challengerId" TEXT NOT NULL,
    "opponentId" TEXT NOT NULL,
    "status" "DuelStatus" NOT NULL DEFAULT 'PENDING',
    "title" TEXT,
    "durationDays" INTEGER NOT NULL,
    "targetSeconds" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "respondedAt" TIMESTAMP(3),
    "challengeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Duel_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Duel_challengeId_key" ON "Duel"("challengeId");
CREATE INDEX "Duel_opponentId_status_idx" ON "Duel"("opponentId", "status");
CREATE INDEX "Duel_challengerId_status_idx" ON "Duel"("challengerId", "status");
CREATE INDEX "Duel_status_expiresAt_idx" ON "Duel"("status", "expiresAt");

ALTER TABLE "Duel"
  ADD CONSTRAINT "Duel_challengerId_fkey"
  FOREIGN KEY ("challengerId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Duel"
  ADD CONSTRAINT "Duel_opponentId_fkey"
  FOREIGN KEY ("opponentId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Duel"
  ADD CONSTRAINT "Duel_challengeId_fkey"
  FOREIGN KEY ("challengeId") REFERENCES "Challenge"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Prisma cannot express CHECK constraints. These mirror the domain limits
-- (MIN/MAX_DUEL_DAYS in duel-terms.ts) so bad rows cannot exist even if a
-- code path skips validation.
ALTER TABLE "Duel"
  ADD CONSTRAINT "Duel_no_self_duel"
  CHECK ("challengerId" <> "opponentId");

ALTER TABLE "Duel"
  ADD CONSTRAINT "Duel_duration_days_range"
  CHECK ("durationDays" BETWEEN 1 AND 14);

ALTER TABLE "Duel"
  ADD CONSTRAINT "Duel_target_seconds_positive"
  CHECK ("targetSeconds" > 0);

-- Only an accepted invite may point at an arena (SET NULL clears it if the
-- challenge is ever hard-deleted).
ALTER TABLE "Duel"
  ADD CONSTRAINT "Duel_arena_only_when_accepted"
  CHECK ("challengeId" IS NULL OR "status" = 'ACCEPTED');

-- At most one PENDING invite per unordered pair of users, so A->B and B->A
-- cannot both be open at once. Prisma cannot express partial expression
-- indexes.
CREATE UNIQUE INDEX "Duel_pending_pair_key"
  ON "Duel" (LEAST("challengerId", "opponentId"), GREATEST("challengerId", "opponentId"))
  WHERE "status" = 'PENDING';

-- Friend request system: one Friendship row per user pair.
-- For PENDING/DECLINED rows senderId is the requester; for BLOCKED rows senderId is the blocker.

CREATE TYPE "FriendshipStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'BLOCKED');

CREATE TABLE "Friendship" (
    "id" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "receiverId" TEXT NOT NULL,
    "status" "FriendshipStatus" NOT NULL DEFAULT 'PENDING',
    "declinedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Friendship_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Friendship_senderId_receiverId_key" ON "Friendship"("senderId", "receiverId");
CREATE INDEX "Friendship_receiverId_status_idx" ON "Friendship"("receiverId", "status");
CREATE INDEX "Friendship_senderId_status_idx" ON "Friendship"("senderId", "status");

ALTER TABLE "Friendship"
  ADD CONSTRAINT "Friendship_senderId_fkey"
  FOREIGN KEY ("senderId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Friendship"
  ADD CONSTRAINT "Friendship_receiverId_fkey"
  FOREIGN KEY ("receiverId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Friendship"
  ADD CONSTRAINT "Friendship_no_self_friend"
  CHECK ("senderId" <> "receiverId");

CREATE UNIQUE INDEX "Friendship_pair_key"
  ON "Friendship" (LEAST("senderId", "receiverId"), GREATEST("senderId", "receiverId"));

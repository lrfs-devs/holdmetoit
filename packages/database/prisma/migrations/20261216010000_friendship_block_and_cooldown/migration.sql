-- Review fixes for the friend request system (#145).
--
-- reciprocalBlock: a BLOCKED row holds the first blocker in senderId; when the other user
--   also blocks, this flag records it so each user's block is stored and removed independently.
-- declinedRequesterId: who the decline cooldown binds. A block rewrites senderId, so the
--   requester must be stored separately for the cooldown to survive block and unblock.

ALTER TABLE "Friendship" ADD COLUMN "reciprocalBlock" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Friendship" ADD COLUMN "declinedRequesterId" TEXT;

-- Existing DECLINED rows: the requester is the sender.
UPDATE "Friendship"
SET "declinedRequesterId" = "senderId"
WHERE "status" = 'DECLINED' AND "declinedAt" IS NOT NULL;

ALTER TABLE "Friendship"
  ADD CONSTRAINT "Friendship_declined_requester_is_member"
  CHECK ("declinedRequesterId" IS NULL OR "declinedRequesterId" IN ("senderId", "receiverId"));

ALTER TABLE "Friendship"
  ADD CONSTRAINT "Friendship_reciprocal_only_when_blocked"
  CHECK ("reciprocalBlock" = false OR "status" = 'BLOCKED');

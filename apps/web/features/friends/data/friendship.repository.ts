import { prisma } from "@/core/db";
import { Prisma } from "@prisma/client";
import type {
   FriendshipDecision,
   FriendshipMutation,
   FriendshipRecord,
} from "../domain/friendship.types";

/** A stored friendship row: the domain record plus identity / timestamps. */
export interface FriendshipRow extends FriendshipRecord {
   id: string;
   createdAt: Date;
   updatedAt: Date;
}

export interface FriendUserSummary {
   id: string;
   username: string | null;
   displayName: string | null;
   image: string | null;
}

/** One entry in a friends / requests / blocked list: the OTHER user. */
export interface FriendshipListItem {
   friendshipId: string;
   /** Last time this row changed (accepted / requested / blocked). */
   updatedAt: Date;
   user: FriendUserSummary;
}

const DEFAULT_LIST_LIMIT = 100;
const MAX_TRANSACTION_ATTEMPTS = 3;

const userSummarySelect = {
   id: true,
   username: true,
   displayName: true,
   image: true,
} satisfies Prisma.UserSelect;

function isBlank(value: string | null | undefined): value is null | undefined {
   return !value || value.trim().length === 0;
}

/** Unique violation (P2002) or serialization failure (P2034): safe to retry. */
function isRetryable(error: unknown): boolean {
   return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2002" || error.code === "P2034")
   );
}

/**
 * The single row between two users, regardless of who sent it.
 * (The database guarantees at most one row per unordered pair.)
 */
export async function findFriendshipBetween(
   userA: string | null | undefined,
   userB: string | null | undefined,
   db: Prisma.TransactionClient = prisma
): Promise<FriendshipRow | null> {
   if (isBlank(userA) || isBlank(userB) || userA === userB) {
      return null;
   }

   return db.friendship.findFirst({
      where: {
         OR: [
            { senderId: userA, receiverId: userB },
            { senderId: userB, receiverId: userA },
         ],
      },
   });
}

/** True when a user with this id exists (guards FK errors on new rows). */
export async function userExists(
   userId: string | null | undefined,
   db: Prisma.TransactionClient = prisma
): Promise<boolean> {
   if (isBlank(userId)) return false;
   const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true },
   });
   return user !== null;
}

/** How many unanswered requests `userId` currently has outstanding. */
export async function countPendingOutgoingRequests(
   userId: string,
   db: Prisma.TransactionClient = prisma
): Promise<number> {
   if (isBlank(userId)) return 0;
   return db.friendship.count({
      where: { senderId: userId, status: "PENDING" },
   });
}

/** Persist a domain mutation. `existing` is the row it was decided against. */
export async function applyFriendshipMutation(
   existing: FriendshipRow | null,
   mutation: FriendshipMutation,
   db: Prisma.TransactionClient = prisma
): Promise<void> {
   switch (mutation.type) {
      case "NOOP":
         return;

      case "CREATE":
         await db.friendship.create({
            data: {
               senderId: mutation.senderId,
               receiverId: mutation.receiverId,
               status: mutation.status,
            },
         });
         return;

      case "UPDATE":
         if (!existing) {
            throw new Error("Cannot UPDATE a friendship that does not exist");
         }
         await db.friendship.update({
            where: { id: existing.id },
            data: {
               senderId: mutation.senderId,
               receiverId: mutation.receiverId,
               status: mutation.status,
               declinedAt: mutation.declinedAt,
            },
         });
         return;

      case "DELETE":
         if (!existing) {
            throw new Error("Cannot DELETE a friendship that does not exist");
         }
         // deleteMany: tolerate the row already being gone.
         await db.friendship.deleteMany({ where: { id: existing.id } });
         return;

      default: {
         const unreachable: never = mutation;
         throw new Error(`Unknown friendship mutation: ${String(unreachable)}`);
      }
   }
}

/**
 * Read the pair's row, ask the domain what to do, and apply it - atomically.
 *
 * `decide` is a domain function (e.g. `(existing) => decideSendRequest({...,
 * existing, now})`), so no business rules live in this layer. The transaction
 * is Serializable; on a unique violation or serialization failure (two people
 * acting on the same pair at once) it retries from a fresh read so the domain
 * always decides against current state.
 *
 * Denied decisions are returned, not thrown, and write nothing.
 */
export async function runFriendshipAction(
   pair: { userId: string; otherUserId: string },
   decide: (existing: FriendshipRecord | null) => FriendshipDecision
): Promise<FriendshipDecision> {
   let lastError: unknown;

   for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt++) {
      try {
         return await prisma.$transaction(
            async (tx) => {
               const existing = await findFriendshipBetween(
                  pair.userId,
                  pair.otherUserId,
                  tx
               );
               const decision = decide(existing);
               if (decision.ok) {
                  await applyFriendshipMutation(
                     existing,
                     decision.mutation,
                     tx
                  );
               }
               return decision;
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
         );
      } catch (error) {
         if (!isRetryable(error)) throw error;
         lastError = error;
      }
   }

   throw lastError;
}

async function listOtherUsers(
   where: Prisma.FriendshipWhereInput,
   pickOther: (row: {
      sender: FriendUserSummary;
      receiver: FriendUserSummary;
      senderId: string;
   }) => FriendUserSummary,
   limit: number
): Promise<FriendshipListItem[]> {
   const rows = await prisma.friendship.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: {
         id: true,
         senderId: true,
         updatedAt: true,
         sender: { select: userSummarySelect },
         receiver: { select: userSummarySelect },
      },
   });

   return rows.map((row) => ({
      friendshipId: row.id,
      updatedAt: row.updatedAt,
      user: pickOther(row),
   }));
}

/** Accepted friends of `userId` (the other side of each friendship). */
export async function listAcceptedFriends(
   userId: string,
   limit: number = DEFAULT_LIST_LIMIT
): Promise<FriendshipListItem[]> {
   if (isBlank(userId)) return [];
   return listOtherUsers(
      {
         status: "ACCEPTED",
         OR: [{ senderId: userId }, { receiverId: userId }],
      },
      (row) => (row.senderId === userId ? row.receiver : row.sender),
      limit
   );
}

/** Pending requests other people sent to `userId`. */
export async function listIncomingRequests(
   userId: string,
   limit: number = DEFAULT_LIST_LIMIT
): Promise<FriendshipListItem[]> {
   if (isBlank(userId)) return [];
   return listOtherUsers(
      { status: "PENDING", receiverId: userId },
      (row) => row.sender,
      limit
   );
}

/** Pending requests `userId` has sent. */
export async function listOutgoingRequests(
   userId: string,
   limit: number = DEFAULT_LIST_LIMIT
): Promise<FriendshipListItem[]> {
   if (isBlank(userId)) return [];
   return listOtherUsers(
      { status: "PENDING", senderId: userId },
      (row) => row.receiver,
      limit
   );
}

/** Users `userId` has blocked (rows where they are the blocker / sender). */
export async function listBlockedUsers(
   userId: string,
   limit: number = DEFAULT_LIST_LIMIT
): Promise<FriendshipListItem[]> {
   if (isBlank(userId)) return [];
   return listOtherUsers(
      { status: "BLOCKED", senderId: userId },
      (row) => row.receiver,
      limit
   );
}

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
   /** Always present on a stored row (the domain record treats them as optional). */
   reciprocalBlock: boolean;
   declinedRequesterId: string | null;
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

/** Rows per page on the friends page lists. */
export const FRIENDS_PAGE_SIZE = 100;
/** Hard ceiling on one page, whatever the caller asks for. */
const MAX_PAGE_SIZE = 200;
const MAX_TRANSACTION_ATTEMPTS = 3;

/** One page of a list. `nextCursor` is null on the last page. */
export interface FriendshipPage {
   items: FriendshipListItem[];
   nextCursor: string | null;
}

export interface FriendshipPageOptions {
   limit?: number;
   /** The `nextCursor` of the previous page. */
   cursor?: string | null;
}

/** What the decider may need besides the pair's row, read in the same transaction. */
export interface FriendshipActionContext {
   /** The acting user's PENDING requests; 0 unless `countPendingOutgoing` is set. */
   pendingOutgoingCount: number;
}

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
               reciprocalBlock: mutation.reciprocalBlock,
               declinedRequesterId: mutation.declinedRequesterId,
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
 * `decide` is a domain function (e.g. `(existing, { pendingOutgoingCount }) =>
 * decideSendRequest({..., existing, pendingOutgoingCount, now})`), so no
 * business rules live in this layer. The transaction is Serializable; on a
 * unique violation or serialization failure (two people acting on the same pair,
 * or one user sending several requests at once) it retries from fresh reads, so
 * the domain always decides against current state.
 *
 * Anything the decision depends on must be read through `tx` on every attempt.
 * `countPendingOutgoing` does that for the acting user's pending-request cap: a
 * count taken before the transaction would let concurrent sends all see the
 * same number, and a retry would reuse it.
 *
 * Denied decisions are returned, not thrown, and write nothing.
 */
export async function runFriendshipAction(
   pair: { userId: string; otherUserId: string },
   decide: (
      existing: FriendshipRecord | null,
      context: FriendshipActionContext
   ) => FriendshipDecision,
   options: { countPendingOutgoing?: boolean } = {}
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
               const pendingOutgoingCount = options.countPendingOutgoing
                  ? await countPendingOutgoingRequests(pair.userId, tx)
                  : 0;
               const decision = decide(existing, { pendingOutgoingCount });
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

/**
 * Keyset cursor: `<updatedAt ISO>|<row id>`. Unlike a row-id cursor it still
 * works when the row it points at was deleted between pages.
 */
function encodeCursor(row: { updatedAt: Date; id: string }): string {
   return `${row.updatedAt.toISOString()}|${row.id}`;
}

function decodeCursor(
   cursor: string | null | undefined
): { updatedAt: Date; id: string } | null {
   if (!cursor) return null;
   const separator = cursor.indexOf("|");
   if (separator <= 0) return null;
   const updatedAt = new Date(cursor.slice(0, separator));
   const id = cursor.slice(separator + 1);
   if (Number.isNaN(updatedAt.getTime()) || id.length === 0) return null;
   return { updatedAt, id };
}

function clampLimit(limit: number | undefined): number {
   if (!Number.isFinite(limit) || (limit as number) < 1) {
      return FRIENDS_PAGE_SIZE;
   }
   return Math.min(Math.floor(limit as number), MAX_PAGE_SIZE);
}

async function listOtherUsers(
   where: Prisma.FriendshipWhereInput,
   pickOther: (row: {
      sender: FriendUserSummary;
      receiver: FriendUserSummary;
      senderId: string;
   }) => FriendUserSummary,
   options: FriendshipPageOptions
): Promise<FriendshipPage> {
   const limit = clampLimit(options.limit);
   const cursor = decodeCursor(options.cursor);

   // Newest first, id as tie-breaker so the order (and so the paging) is stable.
   const afterCursor: Prisma.FriendshipWhereInput | null = cursor
      ? {
           OR: [
              { updatedAt: { lt: cursor.updatedAt } },
              { updatedAt: cursor.updatedAt, id: { lt: cursor.id } },
           ],
        }
      : null;

   // Fetch one extra row to learn whether another page exists.
   const rows = await prisma.friendship.findMany({
      where: afterCursor ? { AND: [where, afterCursor] } : where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: {
         id: true,
         senderId: true,
         updatedAt: true,
         sender: { select: userSummarySelect },
         receiver: { select: userSummarySelect },
      },
   });

   const pageRows = rows.slice(0, limit);
   const lastRow = pageRows[pageRows.length - 1];

   return {
      items: pageRows.map((row) => ({
         friendshipId: row.id,
         updatedAt: row.updatedAt,
         user: pickOther(row),
      })),
      nextCursor: rows.length > limit && lastRow ? encodeCursor(lastRow) : null,
   };
}

const EMPTY_PAGE: FriendshipPage = { items: [], nextCursor: null };

/** Accepted friends of `userId` (the other side of each friendship). */
export async function listAcceptedFriends(
   userId: string,
   options: FriendshipPageOptions = {}
): Promise<FriendshipPage> {
   if (isBlank(userId)) return EMPTY_PAGE;
   return listOtherUsers(
      {
         status: "ACCEPTED",
         OR: [{ senderId: userId }, { receiverId: userId }],
      },
      (row) => (row.senderId === userId ? row.receiver : row.sender),
      options
   );
}

/** Pending requests other people sent to `userId`. */
export async function listIncomingRequests(
   userId: string,
   options: FriendshipPageOptions = {}
): Promise<FriendshipPage> {
   if (isBlank(userId)) return EMPTY_PAGE;
   return listOtherUsers(
      { status: "PENDING", receiverId: userId },
      (row) => row.sender,
      options
   );
}

/** Pending requests `userId` has sent. */
export async function listOutgoingRequests(
   userId: string,
   options: FriendshipPageOptions = {}
): Promise<FriendshipPage> {
   if (isBlank(userId)) return EMPTY_PAGE;
   return listOtherUsers(
      { status: "PENDING", senderId: userId },
      (row) => row.receiver,
      options
   );
}

/**
 * Users `userId` has blocked: rows where they are the first blocker (sender),
 * or the second one (receiver with `reciprocalBlock`).
 */
export async function listBlockedUsers(
   userId: string,
   options: FriendshipPageOptions = {}
): Promise<FriendshipPage> {
   if (isBlank(userId)) return EMPTY_PAGE;
   return listOtherUsers(
      {
         status: "BLOCKED",
         OR: [
            { senderId: userId },
            { receiverId: userId, reciprocalBlock: true },
         ],
      },
      (row) => (row.senderId === userId ? row.receiver : row.sender),
      options
   );
}

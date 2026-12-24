import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/core/db";
import {
   applyFriendshipMutation,
   findFriendshipBetween,
   listAcceptedFriends,
   listBlockedUsers,
   listIncomingRequests,
   listOutgoingRequests,
   runFriendshipAction,
   userExists,
   countPendingOutgoingRequests,
   type FriendshipRow,
} from "./friendship.repository";
import type {
   FriendshipDecision,
   FriendshipRecord,
} from "../domain/friendship.types";

vi.mock("@/core/db", () => ({
   prisma: {
      user: { findUnique: vi.fn() },
      friendship: {
         count: vi.fn(),
         findFirst: vi.fn(),
         findMany: vi.fn(),
         create: vi.fn(),
         update: vi.fn(),
         deleteMany: vi.fn(),
      },
      $transaction: vi.fn((callback) => callback(prisma)),
   },
}));

const ALICE = "user_alice";
const BOB = "user_bob";
const NOW = new Date("2026-12-16T12:00:00.000Z");

function row(overrides: Partial<FriendshipRow> = {}): FriendshipRow {
   return {
      id: "fr_1",
      senderId: ALICE,
      receiverId: BOB,
      status: "PENDING",
      declinedAt: null,
      declinedRequesterId: null,
      reciprocalBlock: false,
      createdAt: NOW,
      updatedAt: NOW,
      ...overrides,
   };
}

function knownError(code: string) {
   return new Prisma.PrismaClientKnownRequestError("boom", {
      code,
      clientVersion: "test",
   });
}

const allowCreate: FriendshipDecision = {
   ok: true,
   outcome: "REQUEST_SENT",
   mutation: {
      type: "CREATE",
      senderId: ALICE,
      receiverId: BOB,
      status: "PENDING",
   },
};

describe("Friendship repository", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.spyOn(Math, "random").mockReturnValue(0);
   });

   describe("findFriendshipBetween", () => {
      it("returns null without querying for blank or identical ids", async () => {
         expect(await findFriendshipBetween("", BOB)).toBeNull();
         expect(await findFriendshipBetween(ALICE, null)).toBeNull();
         expect(await findFriendshipBetween(ALICE, ALICE)).toBeNull();
         expect(prisma.friendship.findFirst).not.toHaveBeenCalled();
      });

      it("looks the pair up in both directions", async () => {
         vi.mocked(prisma.friendship.findFirst).mockResolvedValue(row());

         const result = await findFriendshipBetween(BOB, ALICE);

         expect(result).toEqual(row());
         expect(prisma.friendship.findFirst).toHaveBeenCalledWith({
            where: {
               OR: [
                  { senderId: BOB, receiverId: ALICE },
                  { senderId: ALICE, receiverId: BOB },
               ],
            },
         });
      });
   });

   describe("userExists", () => {
      it("is false for blank ids without querying", async () => {
         expect(await userExists("")).toBe(false);
         expect(await userExists(null)).toBe(false);
         expect(prisma.user.findUnique).not.toHaveBeenCalled();
      });

      it("reflects whether the user row exists", async () => {
         vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
            id: BOB,
         } as never);
         expect(await userExists(BOB)).toBe(true);
         expect(prisma.user.findUnique).toHaveBeenCalledWith({
            where: { id: BOB },
            select: { id: true },
         });

         vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
         expect(await userExists("ghost")).toBe(false);
      });
   });

   describe("countPendingOutgoingRequests", () => {
      it("counts only PENDING requests the user sent", async () => {
         vi.mocked(prisma.friendship.count).mockResolvedValue(7);

         expect(await countPendingOutgoingRequests(ALICE)).toBe(7);
         expect(prisma.friendship.count).toHaveBeenCalledWith({
            where: { senderId: ALICE, status: "PENDING" },
         });
      });

      it("is 0 for a blank id without querying", async () => {
         expect(await countPendingOutgoingRequests("")).toBe(0);
         expect(prisma.friendship.count).not.toHaveBeenCalled();
      });
   });

   describe("applyFriendshipMutation", () => {
      it("creates a row for CREATE", async () => {
         await applyFriendshipMutation(null, {
            type: "CREATE",
            senderId: ALICE,
            receiverId: BOB,
            status: "PENDING",
         });

         expect(prisma.friendship.create).toHaveBeenCalledWith({
            data: { senderId: ALICE, receiverId: BOB, status: "PENDING" },
         });
      });

      it("updates the existing row (including direction) for UPDATE", async () => {
         await applyFriendshipMutation(row(), {
            type: "UPDATE",
            senderId: BOB,
            receiverId: ALICE,
            status: "BLOCKED",
            declinedAt: null,
            reciprocalBlock: true,
            declinedRequesterId: ALICE,
         });

         expect(prisma.friendship.update).toHaveBeenCalledWith({
            where: { id: "fr_1" },
            data: {
               senderId: BOB,
               receiverId: ALICE,
               status: "BLOCKED",
               declinedAt: null,
               reciprocalBlock: true,
               declinedRequesterId: ALICE,
            },
         });
      });

      it("deletes by id for DELETE and tolerates an already-gone row", async () => {
         await applyFriendshipMutation(row(), { type: "DELETE" });

         expect(prisma.friendship.deleteMany).toHaveBeenCalledWith({
            where: { id: "fr_1" },
         });
      });

      it("does nothing for NOOP", async () => {
         await applyFriendshipMutation(row(), { type: "NOOP" });

         expect(prisma.friendship.create).not.toHaveBeenCalled();
         expect(prisma.friendship.update).not.toHaveBeenCalled();
         expect(prisma.friendship.deleteMany).not.toHaveBeenCalled();
      });

      it("throws when UPDATE or DELETE has no existing row", async () => {
         await expect(
            applyFriendshipMutation(null, { type: "DELETE" })
         ).rejects.toThrow(/does not exist/);
         await expect(
            applyFriendshipMutation(null, {
               type: "UPDATE",
               senderId: ALICE,
               receiverId: BOB,
               status: "ACCEPTED",
               declinedAt: null,
               reciprocalBlock: false,
               declinedRequesterId: null,
            })
         ).rejects.toThrow(/does not exist/);
      });
   });

   describe("runFriendshipAction", () => {
      const pair = { userId: ALICE, otherUserId: BOB };

      it("reads, decides, and applies inside a Serializable transaction", async () => {
         vi.mocked(prisma.friendship.findFirst).mockResolvedValue(null);
         const decide = vi.fn().mockReturnValue(allowCreate);

         const result = await runFriendshipAction(pair, decide);

         expect(result).toEqual(allowCreate);
         expect(decide).toHaveBeenCalledWith(null, { pendingOutgoingCount: 0 });
         expect(prisma.friendship.count).not.toHaveBeenCalled();
         expect(prisma.friendship.create).toHaveBeenCalledTimes(1);
         expect(prisma.$transaction).toHaveBeenCalledWith(
            expect.any(Function),
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
         );
      });

      it("passes the existing record to the decider", async () => {
         const existing = row({ status: "ACCEPTED" });
         vi.mocked(prisma.friendship.findFirst).mockResolvedValue(existing);
         const decide = vi.fn().mockReturnValue({
            ok: true,
            outcome: "UNFRIENDED",
            mutation: { type: "DELETE" },
         } satisfies FriendshipDecision);

         await runFriendshipAction(pair, decide);

         expect(decide).toHaveBeenCalledWith(
            expect.objectContaining({ senderId: ALICE, status: "ACCEPTED" }),
            { pendingOutgoingCount: 0 }
         );
         expect(prisma.friendship.deleteMany).toHaveBeenCalledWith({
            where: { id: "fr_1" },
         });
      });

      it("counts pending requests inside the transaction, fresh on every attempt", async () => {
         // Attempt 1 sees 24 pending and loses a race (P2034); by attempt 2 the
         // competing send has committed, so the count is 25.
         vi.mocked(prisma.friendship.findFirst).mockResolvedValue(null);
         vi.mocked(prisma.friendship.count)
            .mockResolvedValueOnce(24)
            .mockResolvedValueOnce(25);
         vi.mocked(prisma.friendship.create).mockRejectedValueOnce(
            knownError("P2034")
         );
         const decide = vi.fn(
            (
               _existing: FriendshipRecord | null,
               { pendingOutgoingCount }: { pendingOutgoingCount: number }
            ): FriendshipDecision =>
               pendingOutgoingCount >= 25
                  ? { ok: false, reason: "TOO_MANY_PENDING" }
                  : allowCreate
         );

         const result = await runFriendshipAction(pair, decide, {
            countPendingOutgoing: true,
         });

         expect(result).toEqual({ ok: false, reason: "TOO_MANY_PENDING" });
         expect(decide).toHaveBeenNthCalledWith(1, null, {
            pendingOutgoingCount: 24,
         });
         expect(decide).toHaveBeenNthCalledWith(2, null, {
            pendingOutgoingCount: 25,
         });
         expect(prisma.friendship.count).toHaveBeenCalledTimes(2);
         expect(prisma.friendship.count).toHaveBeenCalledWith({
            where: { senderId: ALICE, status: "PENDING" },
         });
         expect(prisma.friendship.create).toHaveBeenCalledTimes(1);
      });

      it("returns denials without writing anything", async () => {
         vi.mocked(prisma.friendship.findFirst).mockResolvedValue(null);
         const denied: FriendshipDecision = { ok: false, reason: "NOT_FOUND" };

         const result = await runFriendshipAction(pair, () => denied);

         expect(result).toBe(denied);
         expect(prisma.friendship.create).not.toHaveBeenCalled();
         expect(prisma.friendship.update).not.toHaveBeenCalled();
         expect(prisma.friendship.deleteMany).not.toHaveBeenCalled();
      });

      it("skips the lookup and lets the domain reject a self-pair", async () => {
         const decide = vi
            .fn()
            .mockReturnValue({ ok: false, reason: "SELF_ACTION" });

         await runFriendshipAction(
            { userId: ALICE, otherUserId: ALICE },
            decide
         );

         expect(prisma.friendship.findFirst).not.toHaveBeenCalled();
         expect(decide).toHaveBeenCalledWith(null, { pendingOutgoingCount: 0 });
      });

      it("retries on a unique violation and decides against fresh state", async () => {
         // 1st attempt: nothing there -> create -> a concurrent request wins (P2002)
         // 2nd attempt: the other person's request is now visible
         vi.mocked(prisma.friendship.findFirst)
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(row({ senderId: BOB, receiverId: ALICE }));
         vi.mocked(prisma.friendship.create).mockRejectedValueOnce(
            knownError("P2002")
         );
         const decide = vi.fn((existing: FriendshipRecord | null) =>
            existing
               ? ({
                    ok: true,
                    outcome: "AUTO_ACCEPTED",
                    mutation: {
                       type: "UPDATE",
                       senderId: BOB,
                       receiverId: ALICE,
                       status: "ACCEPTED",
                       declinedAt: null,
                       reciprocalBlock: false,
                       declinedRequesterId: null,
                    },
                 } satisfies FriendshipDecision)
               : allowCreate
         );

         const result = await runFriendshipAction(pair, decide);

         expect(decide).toHaveBeenCalledTimes(2);
         expect(decide).toHaveBeenNthCalledWith(1, null, {
            pendingOutgoingCount: 0,
         });
         expect(result).toMatchObject({ ok: true, outcome: "AUTO_ACCEPTED" });
         expect(prisma.friendship.update).toHaveBeenCalledTimes(1);
      });

      it("also retries serialization failures (P2034)", async () => {
         vi.mocked(prisma.friendship.findFirst).mockResolvedValue(null);
         vi.mocked(prisma.friendship.create)
            .mockRejectedValueOnce(knownError("P2034"))
            .mockResolvedValueOnce({} as never);

         const result = await runFriendshipAction(pair, () => allowCreate);

         expect(result).toEqual(allowCreate);
         expect(prisma.$transaction).toHaveBeenCalledTimes(2);
      });

      it("gives up after 6 attempts and rethrows the last error", async () => {
         vi.mocked(prisma.friendship.findFirst).mockResolvedValue(null);
         vi.mocked(prisma.friendship.create).mockRejectedValue(
            knownError("P2002")
         );

         await expect(
            runFriendshipAction(pair, () => allowCreate)
         ).rejects.toMatchObject({ code: "P2002" });
         expect(prisma.$transaction).toHaveBeenCalledTimes(6);
      });

      it.each([
         [
            "a conflict that only surfaces at COMMIT (P2039)",
            () =>
               new Prisma.PrismaClientKnownRequestError("commit failed", {
                  code: "P2039",
                  clientVersion: "test",
                  meta: {
                     driverAdapterError: {
                        cause: {
                           kind: "TransactionWriteConflict",
                           originalCode: "40001",
                        },
                     },
                  },
               }),
         ],
         [
            "an unwrapped driver adapter error",
            () =>
               Object.assign(new Error("adapter"), {
                  name: "DriverAdapterError",
                  cause: {
                     kind: "TransactionWriteConflict",
                     originalCode: "40001",
                  },
               }),
         ],
         [
            "an aborted transaction after a swallowed conflict (25P02)",
            () =>
               new Prisma.PrismaClientKnownRequestError("aborted", {
                  code: "P2039",
                  clientVersion: "test",
                  meta: {
                     driverAdapterError: { cause: { originalCode: "25P02" } },
                  },
               }),
         ],
      ])("retries %s instead of failing the request", async (_label, make) => {
         vi.mocked(prisma.friendship.findFirst).mockResolvedValue(null);
         vi.mocked(prisma.friendship.create)
            .mockRejectedValueOnce(make())
            .mockResolvedValueOnce({} as never);

         await expect(
            runFriendshipAction(pair, () => allowCreate)
         ).resolves.toEqual(allowCreate);
         expect(prisma.$transaction).toHaveBeenCalledTimes(2);
      });

      it("does not retry unrelated errors", async () => {
         vi.mocked(prisma.friendship.findFirst).mockResolvedValue(null);
         vi.mocked(prisma.friendship.create).mockRejectedValue(
            new Error("connection lost")
         );

         await expect(
            runFriendshipAction(pair, () => allowCreate)
         ).rejects.toThrow("connection lost");
         expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      });
   });

   describe("lists", () => {
      const alice = {
         id: ALICE,
         username: "alice",
         displayName: "Alice",
         image: null,
      };
      const bob = { id: BOB, username: "bob", displayName: "Bob", image: null };

      function listRow(senderId: string, id = "fr_1", updatedAt = NOW) {
         return {
            id,
            senderId,
            updatedAt,
            sender: senderId === ALICE ? alice : bob,
            receiver: senderId === ALICE ? bob : alice,
         };
      }

      const emptyPage = { items: [], nextCursor: null };

      it("returns an empty page without querying for a blank user id", async () => {
         expect(await listAcceptedFriends("")).toEqual(emptyPage);
         expect(await listIncomingRequests("")).toEqual(emptyPage);
         expect(await listOutgoingRequests("")).toEqual(emptyPage);
         expect(await listBlockedUsers("")).toEqual(emptyPage);
         expect(prisma.friendship.findMany).not.toHaveBeenCalled();
      });

      it("listAcceptedFriends returns the other side, whichever direction", async () => {
         const carol = {
            id: "user_carol",
            username: "carol",
            displayName: "Carol",
            image: null,
         };
         vi.mocked(prisma.friendship.findMany).mockResolvedValue([
            listRow(ALICE), // Alice sent to Bob
            {
               ...listRow("user_carol", "fr_2"),
               sender: carol,
               receiver: alice,
            }, // Carol sent to Alice
         ] as never);

         const result = await listAcceptedFriends(ALICE);

         expect(result.items.map((item) => item.user.id)).toEqual([
            BOB,
            "user_carol",
         ]);
         expect(result.nextCursor).toBeNull();
         expect(prisma.friendship.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
               where: {
                  status: "ACCEPTED",
                  OR: [{ senderId: ALICE }, { receiverId: ALICE }],
               },
               orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
               take: 101,
            })
         );
      });

      it("listIncomingRequests shows the senders of PENDING rows addressed to the user", async () => {
         vi.mocked(prisma.friendship.findMany).mockResolvedValue([
            listRow(BOB),
         ] as never);

         const result = await listIncomingRequests(ALICE);

         expect(result.items).toEqual([
            { friendshipId: "fr_1", updatedAt: NOW, user: bob },
         ]);
         expect(prisma.friendship.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
               where: { status: "PENDING", receiverId: ALICE },
            })
         );
      });

      it("listOutgoingRequests shows the receivers of the user's PENDING rows", async () => {
         vi.mocked(prisma.friendship.findMany).mockResolvedValue([
            listRow(ALICE),
         ] as never);

         const result = await listOutgoingRequests(ALICE);

         expect(result.items[0]?.user).toEqual(bob);
         expect(prisma.friendship.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
               where: { status: "PENDING", senderId: ALICE },
            })
         );
      });

      it("listBlockedUsers lists each block the user holds, as first or second blocker", async () => {
         vi.mocked(prisma.friendship.findMany).mockResolvedValue([
            listRow(ALICE),
            listRow(BOB, "fr_2"), // Bob blocked first; Alice blocked back
         ] as never);

         const result = await listBlockedUsers(ALICE, { limit: 10 });

         expect(result.items.map((item) => item.user.id)).toEqual([BOB, BOB]);
         expect(prisma.friendship.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
               where: {
                  status: "BLOCKED",
                  OR: [
                     { senderId: ALICE },
                     { receiverId: ALICE, reciprocalBlock: true },
                  ],
               },
               take: 11,
            })
         );
      });

      describe("pagination", () => {
         const t1 = new Date("2026-12-16T11:00:00.000Z");
         const t2 = new Date("2026-12-16T10:00:00.000Z");

         it("keeps the query bounded and reports the next cursor when more rows exist", async () => {
            // limit 2 -> asks for 3; a third row means another page exists.
            vi.mocked(prisma.friendship.findMany).mockResolvedValue([
               listRow(BOB, "fr_3", NOW),
               listRow(BOB, "fr_2", t1),
               listRow(BOB, "fr_1", t2),
            ] as never);

            const page = await listIncomingRequests(ALICE, { limit: 2 });

            expect(prisma.friendship.findMany).toHaveBeenCalledWith(
               expect.objectContaining({ take: 3 })
            );
            expect(page.items.map((item) => item.friendshipId)).toEqual([
               "fr_3",
               "fr_2",
            ]);
            expect(page.nextCursor).toBe(`${t1.toISOString()}|fr_2`);
         });

         it("has no next cursor on the last page", async () => {
            vi.mocked(prisma.friendship.findMany).mockResolvedValue([
               listRow(BOB, "fr_1", t2),
            ] as never);

            const page = await listIncomingRequests(ALICE, { limit: 2 });

            expect(page.nextCursor).toBeNull();
         });

         it("continues after the cursor with a keyset filter, so deleted rows do not break it", async () => {
            vi.mocked(prisma.friendship.findMany).mockResolvedValue(
               [] as never
            );

            await listIncomingRequests(ALICE, {
               cursor: `${t1.toISOString()}|fr_2`,
            });

            expect(prisma.friendship.findMany).toHaveBeenCalledWith(
               expect.objectContaining({
                  where: {
                     AND: [
                        { status: "PENDING", receiverId: ALICE },
                        {
                           OR: [
                              { updatedAt: { lt: t1 } },
                              { updatedAt: t1, id: { lt: "fr_2" } },
                           ],
                        },
                     ],
                  },
               })
            );
         });

         it("ignores a malformed cursor and starts from the top", async () => {
            vi.mocked(prisma.friendship.findMany).mockResolvedValue(
               [] as never
            );

            await listIncomingRequests(ALICE, { cursor: "garbage" });

            expect(prisma.friendship.findMany).toHaveBeenCalledWith(
               expect.objectContaining({
                  where: { status: "PENDING", receiverId: ALICE },
               })
            );
         });

         it("caps the page size", async () => {
            vi.mocked(prisma.friendship.findMany).mockResolvedValue(
               [] as never
            );

            await listIncomingRequests(ALICE, { limit: 100000 });

            expect(prisma.friendship.findMany).toHaveBeenCalledWith(
               expect.objectContaining({ take: 201 })
            );
         });
      });
   });
});

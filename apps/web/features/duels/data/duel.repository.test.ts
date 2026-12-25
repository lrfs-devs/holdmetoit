import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/core/db";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import {
   acceptDuelInvite,
   areAcceptedFriends,
   cancelDuelInvite,
   createDuelInvite,
   declineDuelInvite,
   expireStaleDuelInvites,
   findBusyUserIds,
   findDuelByChallengeId,
   listIncomingDuelInvites,
   listOutgoingDuelInvites,
   userExists,
} from "./duel.repository";
import {
   MAX_PENDING_OUTGOING_DUELS,
   type DuelTerms,
} from "../domain/duel-terms";

vi.mock("@/core/db", () => ({
   prisma: {
      $transaction: vi.fn((callback) => callback(prisma)),
      duel: {
         findFirst: vi.fn(),
         findUnique: vi.fn(),
         findMany: vi.fn(),
         count: vi.fn(),
         create: vi.fn(),
         update: vi.fn(),
         updateMany: vi.fn(),
      },
      user: { findUnique: vi.fn() },
      friendship: { findFirst: vi.fn() },
      challengeParticipant: { findMany: vi.fn(), createMany: vi.fn() },
      challenge: { create: vi.fn() },
   },
}));
vi.mock("@/features/audit/data/audit-log.repository", () => ({
   recordAuditEvent: vi.fn(),
}));

const H = 3600;
const NOW = new Date("2026-12-20T15:00:00.000Z");
const terms: DuelTerms = {
   durationDays: 2,
   targetSeconds: 10 * H,
   title: null,
};

const alice = {
   id: "alice",
   username: "alice",
   displayName: "Alice",
   image: null,
};
const bob = { id: "bob", username: "bob", displayName: "Bob", image: null };

function duelRow(overrides: Record<string, unknown> = {}) {
   return {
      id: "duel_1",
      challengerId: "alice",
      opponentId: "bob",
      status: "PENDING",
      title: null,
      durationDays: 2,
      targetSeconds: 10 * H,
      expiresAt: new Date(NOW.getTime() + 60 * 60 * 1000),
      createdAt: NOW,
      challenger: alice,
      opponent: bob,
      ...overrides,
   };
}

function allowFriendship(friends: boolean) {
   vi.mocked(prisma.friendship.findFirst).mockResolvedValue(
      friends ? ({ id: "fr_1" } as never) : null
   );
}

describe("duel repository", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      allowFriendship(true);
      vi.mocked(prisma.challengeParticipant.findMany).mockResolvedValue([]);
   });

   describe("areAcceptedFriends", () => {
      it("is false for blank or identical ids without querying", async () => {
         expect(await areAcceptedFriends("", "bob")).toBe(false);
         expect(await areAcceptedFriends("alice", "")).toBe(false);
         expect(await areAcceptedFriends("alice", "alice")).toBe(false);
         expect(prisma.friendship.findFirst).not.toHaveBeenCalled();
      });

      it("looks for an ACCEPTED friendship in either direction", async () => {
         await areAcceptedFriends("alice", "bob");

         expect(prisma.friendship.findFirst).toHaveBeenCalledWith({
            where: {
               status: "ACCEPTED",
               OR: [
                  { senderId: "alice", receiverId: "bob" },
                  { senderId: "bob", receiverId: "alice" },
               ],
            },
            select: { id: true },
         });
      });
   });

   describe("userExists", () => {
      it("is false for a blank id without querying", async () => {
         expect(await userExists("")).toBe(false);
         expect(await userExists(null)).toBe(false);
         expect(prisma.user.findUnique).not.toHaveBeenCalled();
      });

      it("reflects whether the user row exists", async () => {
         vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
            id: "bob",
         } as never);
         expect(await userExists("bob")).toBe(true);
         vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
         expect(await userExists("ghost")).toBe(false);
      });
   });

   describe("findBusyUserIds", () => {
      it("uses the same filters and UTC-day bounds as study-log ingestion", async () => {
         vi.mocked(prisma.challengeParticipant.findMany).mockResolvedValue([
            { userId: "bob" },
         ] as never);

         const busy = await findBusyUserIds(["alice", "bob"], {
            startAt: new Date("2026-12-21T00:00:00.000Z"),
            endAt: new Date("2026-12-22T23:59:59.999Z"),
         });

         expect(busy).toEqual(["bob"]);
         expect(prisma.challengeParticipant.findMany).toHaveBeenCalledWith({
            where: {
               userId: { in: ["alice", "bob"] },
               OR: [
                  { isWithdrawn: false },
                  { challenge: { duel: { isNot: null } } },
               ],
               challenge: {
                  isDeleted: false,
                  resultsLockedAt: null,
                  startAt: { lte: new Date("2026-12-22T23:59:59.999Z") },
                  endAt: { gte: new Date("2026-12-21T00:00:00.000Z") },
               },
            },
            select: { userId: true },
            distinct: ["userId"],
         });
      });
   });

   describe("createDuelInvite", () => {
      const send = () =>
         createDuelInvite({
            challengerId: "alice",
            opponentId: "bob",
            terms,
            now: NOW,
         });

      beforeEach(() => {
         vi.mocked(prisma.duel.findFirst).mockResolvedValue(null);
         vi.mocked(prisma.duel.count).mockResolvedValue(0);
         vi.mocked(prisma.duel.create).mockResolvedValue({
            id: "duel_1",
            challengerId: "alice",
            opponentId: "bob",
            durationDays: 2,
            targetSeconds: 10 * H,
            title: null,
         } as never);
      });

      it("creates a pending invite that expires in 72 hours", async () => {
         const result = await send();

         expect(result).toEqual({
            ok: true,
            outcome: "INVITED",
            duelId: "duel_1",
            challengeId: null,
            duel: {
               id: "duel_1",
               challengerId: "alice",
               opponentId: "bob",
               durationDays: 2,
               targetSeconds: 10 * H,
               title: null,
               startAt: null,
               endAt: null,
               challengeId: null,
            },
         });
         expect(prisma.duel.create).toHaveBeenCalledWith({
            data: {
               challengerId: "alice",
               opponentId: "bob",
               title: null,
               durationDays: 2,
               targetSeconds: 10 * H,
               expiresAt: new Date("2026-12-23T15:00:00.000Z"),
            },
            select: {
               id: true,
               challengerId: true,
               opponentId: true,
               durationDays: true,
               targetSeconds: true,
               title: true,
            },
         });
      });

      it("runs in a Serializable transaction", async () => {
         await send();

         expect(prisma.$transaction).toHaveBeenCalledWith(
            expect.any(Function),
            {
               isolationLevel: "Serializable",
            }
         );
      });

      it("keeps a custom title", async () => {
         await createDuelInvite({
            challengerId: "alice",
            opponentId: "bob",
            terms: { ...terms, title: "Finals showdown" },
            now: NOW,
         });

         expect(
            vi.mocked(prisma.duel.create).mock.calls[0]?.[0].data
         ).toMatchObject({
            title: "Finals showdown",
         });
      });

      it("only counts live invites when checking the pair and the cap", async () => {
         await send();

         expect(prisma.duel.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
               where: expect.objectContaining({
                  status: "PENDING",
                  expiresAt: { gt: NOW },
               }),
            })
         );
         expect(prisma.duel.count).toHaveBeenCalledWith({
            where: {
               challengerId: "alice",
               status: "PENDING",
               expiresAt: { gt: NOW },
            },
         });
      });

      it("sweeps expired invites for the pair so they stop holding its slot", async () => {
         await send();

         expect(prisma.duel.updateMany).toHaveBeenCalledWith({
            where: {
               status: "PENDING",
               expiresAt: { lte: NOW },
               OR: [
                  { challengerId: "alice", opponentId: "bob" },
                  { challengerId: "bob", opponentId: "alice" },
               ],
            },
            data: { status: "EXPIRED", respondedAt: NOW },
         });
      });

      it.each([
         ["strangers", () => allowFriendship(false), "NOT_FRIENDS"],
         [
            "a pair with an open invite",
            () =>
               vi
                  .mocked(prisma.duel.findFirst)
                  .mockResolvedValue({ id: "x" } as never),
            "INVITE_ALREADY_PENDING",
         ],
         [
            "a user at the pending cap",
            () =>
               vi
                  .mocked(prisma.duel.count)
                  .mockResolvedValue(MAX_PENDING_OUTGOING_DUELS),
            "TOO_MANY_PENDING",
         ],
      ])("refuses %s and writes no invite", async (_label, arrange, reason) => {
         arrange();

         expect(await send()).toEqual({ ok: false, reason });
         expect(prisma.duel.create).not.toHaveBeenCalled();
      });

      describe("decline cooldown", () => {
         it("looks for the opponent's latest decline of THIS challenger within 24 hours", async () => {
            await send();

            expect(prisma.duel.findFirst).toHaveBeenCalledWith({
               where: {
                  challengerId: "alice",
                  opponentId: "bob",
                  status: { in: ["DECLINED", "CANCELLED"] },
                  respondedAt: { gt: new Date("2026-12-19T15:00:00.000Z") },
               },
               orderBy: { respondedAt: "desc" },
               select: { respondedAt: true },
            });
         });

         it("refuses with the time they may try again after a recent decline", async () => {
            const declinedAt = new Date(NOW.getTime() - 2 * 60 * 60 * 1000);
            vi.mocked(prisma.duel.findFirst)
               .mockResolvedValueOnce(null) // an open invite between them
               .mockResolvedValueOnce({ respondedAt: declinedAt } as never);

            expect(await send()).toEqual({
               ok: false,
               reason: "COOLDOWN_ACTIVE",
               availableAt: new Date("2026-12-21T13:00:00.000Z"),
            });
            expect(prisma.duel.create).not.toHaveBeenCalled();
         });

         it("allows a new invite when there was no recent decline", async () => {
            expect((await send()).ok).toBe(true);
         });
      });

      it("refuses a self-challenge without touching the database", async () => {
         const result = await createDuelInvite({
            challengerId: "alice",
            opponentId: "alice",
            terms,
            now: NOW,
         });

         expect(result).toEqual({ ok: false, reason: "SELF_DUEL" });
         expect(prisma.duel.create).not.toHaveBeenCalled();
      });
   });

   describe("acceptDuelInvite", () => {
      const arena = {
         id: "arena_1",
         title: "Alice vs Bob",
         format: "TEAM_VS_TEAM",
         teams: [
            { id: "team_a", sortOrder: 0 },
            { id: "team_b", sortOrder: 1 },
         ],
      };

      const accept = (actorId = "bob") =>
         acceptDuelInvite({ duelId: "duel_1", actorId, now: NOW });

      beforeEach(() => {
         vi.mocked(prisma.duel.findUnique).mockResolvedValue(
            duelRow() as never
         );
         vi.mocked(prisma.challenge.create).mockResolvedValue(arena as never);
      });

      it("creates the arena, enrolls both duelists, links the invite, and audits it", async () => {
         const result = await accept();

         expect(result).toEqual({
            ok: true,
            outcome: "ACCEPTED",
            duelId: "duel_1",
            challengeId: "arena_1",
            duel: {
               id: "duel_1",
               challengerId: "alice",
               opponentId: "bob",
               durationDays: 2,
               targetSeconds: 10 * H,
               title: null,
               startAt: new Date("2026-12-21T00:00:00.000Z"),
               endAt: new Date("2026-12-22T23:59:59.999Z"),
               challengeId: "arena_1",
            },
         });

         expect(prisma.challenge.create).toHaveBeenCalledWith({
            data: {
               title: "Alice vs Bob",
               format: "TEAM_VS_TEAM",
               startAt: new Date("2026-12-21T00:00:00.000Z"),
               endAt: new Date("2026-12-22T23:59:59.999Z"),
               hostId: null,
               rewardCoins: 0,
               isBettingEnabled: false,
               lockedCapChallengeHoursAtTarget: false,
               teams: {
                  create: [
                     {
                        name: "Alice",
                        color: "#3b82f6",
                        maxMembers: 1,
                        sortOrder: 0,
                     },
                     {
                        name: "Bob",
                        color: "#d9822b",
                        maxMembers: 1,
                        sortOrder: 1,
                     },
                  ],
               },
            },
            include: { teams: { orderBy: { sortOrder: "asc" } } },
         });

         expect(prisma.challengeParticipant.createMany).toHaveBeenCalledWith({
            data: [
               {
                  challengeId: "arena_1",
                  userId: "alice",
                  teamId: "team_a",
                  targetSeconds: 10 * H,
               },
               {
                  challengeId: "arena_1",
                  userId: "bob",
                  teamId: "team_b",
                  targetSeconds: 10 * H,
               },
            ],
         });

         expect(prisma.duel.update).toHaveBeenCalledWith({
            where: { id: "duel_1" },
            data: {
               status: "ACCEPTED",
               respondedAt: NOW,
               challengeId: "arena_1",
            },
         });

         expect(recordAuditEvent).toHaveBeenCalledWith(
            expect.objectContaining({
               actorId: "bob",
               actionType: "CHALLENGE_CREATED",
               targetEntityId: "arena_1",
               challengeId: "arena_1",
            }),
            { transactionClient: prisma }
         );
      });

      it("uses a custom title for the arena", async () => {
         vi.mocked(prisma.duel.findUnique).mockResolvedValue(
            duelRow({ title: "Finals showdown" }) as never
         );

         await accept();

         expect(
            vi.mocked(prisma.challenge.create).mock.calls[0]?.[0].data
         ).toMatchObject({
            title: "Finals showdown",
         });
      });

      it("tells identical display names apart so the team index accepts both", async () => {
         vi.mocked(prisma.duel.findUnique).mockResolvedValue(
            duelRow({
               challenger: { ...alice, displayName: "Sam" },
               opponent: { ...bob, displayName: "SAM" },
            }) as never
         );

         await accept();

         const teams = vi.mocked(prisma.challenge.create).mock.calls[0]?.[0]
            .data.teams as { create: { name: string }[] };
         expect(teams.create.map((team) => team.name)).toEqual([
            "Sam (challenger)",
            "SAM (opponent)",
         ]);
      });

      it("checks availability for the duel's own window, for both duelists", async () => {
         await accept();

         expect(prisma.challengeParticipant.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
               where: expect.objectContaining({
                  userId: { in: ["alice", "bob"] },
                  challenge: expect.objectContaining({
                     startAt: { lte: new Date("2026-12-22T23:59:59.999Z") },
                     endAt: { gte: new Date("2026-12-21T00:00:00.000Z") },
                  }),
               }),
            })
         );
      });

      it.each([
         ["the opponent is busy", ["bob"]],
         ["the challenger is busy", ["alice"]],
      ])("creates nothing when %s", async (_label, busy) => {
         vi.mocked(prisma.challengeParticipant.findMany).mockResolvedValue(
            busy.map((userId) => ({ userId })) as never
         );

         expect(await accept()).toEqual({
            ok: false,
            reason: "PARTICIPANT_BUSY",
         });
         expect(prisma.challenge.create).not.toHaveBeenCalled();
         expect(prisma.challengeParticipant.createMany).not.toHaveBeenCalled();
         expect(prisma.duel.update).not.toHaveBeenCalled();
         expect(recordAuditEvent).not.toHaveBeenCalled();
      });

      it("creates nothing when the friendship has ended", async () => {
         allowFriendship(false);

         expect(await accept()).toEqual({ ok: false, reason: "NOT_FRIENDS" });
         expect(prisma.challenge.create).not.toHaveBeenCalled();
      });

      it.each([
         ["the challenger", "alice", "NOT_OPPONENT"],
         ["a stranger", "carol", "NOT_FOUND"],
      ])("refuses %s", async (_label, actorId, reason) => {
         expect(await accept(actorId)).toEqual({ ok: false, reason });
         expect(prisma.challenge.create).not.toHaveBeenCalled();
      });

      it("reports NOT_FOUND for a missing invite and skips the other lookups", async () => {
         vi.mocked(prisma.duel.findUnique).mockResolvedValue(null);

         expect(await accept()).toEqual({ ok: false, reason: "NOT_FOUND" });
         expect(prisma.friendship.findFirst).not.toHaveBeenCalled();
         expect(prisma.challengeParticipant.findMany).not.toHaveBeenCalled();
      });

      it.each(["ACCEPTED", "DECLINED", "CANCELLED", "EXPIRED"])(
         "refuses a %s invite",
         async (status) => {
            vi.mocked(prisma.duel.findUnique).mockResolvedValue(
               duelRow({ status }) as never
            );

            expect(await accept()).toEqual({
               ok: false,
               reason: "INVALID_STATE",
            });
            expect(prisma.challenge.create).not.toHaveBeenCalled();
         }
      );

      it("persists EXPIRED when the invite has timed out, then refuses", async () => {
         vi.mocked(prisma.duel.findUnique).mockResolvedValue(
            duelRow({ expiresAt: new Date(NOW.getTime() - 1) }) as never
         );

         expect(await accept()).toEqual({ ok: false, reason: "EXPIRED" });
         expect(prisma.duel.update).toHaveBeenCalledWith({
            where: { id: "duel_1" },
            data: { status: "EXPIRED", respondedAt: NOW },
         });
         expect(prisma.challenge.create).not.toHaveBeenCalled();
      });

      it("fails loudly if the arena comes back without its two teams", async () => {
         vi.mocked(prisma.challenge.create).mockResolvedValue({
            ...arena,
            teams: [arena.teams[0]],
         } as never);

         await expect(accept()).rejects.toThrow(/two teams/);
         expect(prisma.challengeParticipant.createMany).not.toHaveBeenCalled();
      });
   });

   describe.each([
      ["declineDuelInvite", declineDuelInvite, "bob", "alice", "DECLINED"],
      ["cancelDuelInvite", cancelDuelInvite, "alice", "bob", "CANCELLED"],
   ] as const)("%s", (_name, close, rightActor, wrongActor, finalStatus) => {
      beforeEach(() => {
         vi.mocked(prisma.duel.findUnique).mockResolvedValue(
            duelRow() as never
         );
      });

      it(`closes a pending invite as ${finalStatus}`, async () => {
         const result = await close({
            duelId: "duel_1",
            actorId: rightActor,
            now: NOW,
         });

         expect(result).toMatchObject({
            ok: true,
            outcome: finalStatus,
            duelId: "duel_1",
            challengeId: null,
            duel: {
               id: "duel_1",
               challengerId: "alice",
               opponentId: "bob",
               startAt: null,
               challengeId: null,
            },
         });
         expect(prisma.duel.update).toHaveBeenCalledWith({
            where: { id: "duel_1" },
            data: { status: finalStatus, respondedAt: NOW },
         });
      });

      it("refuses the wrong participant, strangers, and missing invites without writing", async () => {
         const wrong = await close({
            duelId: "duel_1",
            actorId: wrongActor,
            now: NOW,
         });
         const stranger = await close({
            duelId: "duel_1",
            actorId: "carol",
            now: NOW,
         });
         vi.mocked(prisma.duel.findUnique).mockResolvedValue(null);
         const missing = await close({
            duelId: "nope",
            actorId: rightActor,
            now: NOW,
         });

         expect(wrong.ok).toBe(false);
         expect(stranger).toEqual({ ok: false, reason: "NOT_FOUND" });
         expect(missing).toEqual({ ok: false, reason: "NOT_FOUND" });
         expect(prisma.duel.update).not.toHaveBeenCalled();
      });

      it("will not close an invite that was already answered", async () => {
         vi.mocked(prisma.duel.findUnique).mockResolvedValue(
            duelRow({ status: "ACCEPTED" }) as never
         );

         expect(
            await close({ duelId: "duel_1", actorId: rightActor, now: NOW })
         ).toEqual({ ok: false, reason: "INVALID_STATE" });
         expect(prisma.duel.update).not.toHaveBeenCalled();
      });
   });

   describe("expireStaleDuelInvites", () => {
      it("expires only the stale pending invites and returns how many", async () => {
         vi.mocked(prisma.duel.findMany).mockResolvedValue([
            {
               id: "d1",
               status: "PENDING",
               expiresAt: new Date(NOW.getTime() - 1),
            },
            {
               id: "d2",
               status: "PENDING",
               expiresAt: new Date(NOW.getTime() - 5000),
            },
         ] as never);
         vi.mocked(prisma.duel.updateMany).mockResolvedValue({ count: 2 });

         expect(await expireStaleDuelInvites(NOW)).toBe(2);
         expect(prisma.duel.findMany).toHaveBeenCalledWith({
            where: { status: "PENDING", expiresAt: { lte: NOW } },
            select: { id: true, status: true, expiresAt: true },
         });
         expect(prisma.duel.updateMany).toHaveBeenCalledWith({
            where: { id: { in: ["d1", "d2"] }, status: "PENDING" },
            data: { status: "EXPIRED", respondedAt: NOW },
         });
      });

      it("does nothing when there is nothing to expire", async () => {
         vi.mocked(prisma.duel.findMany).mockResolvedValue([]);

         expect(await expireStaleDuelInvites(NOW)).toBe(0);
         expect(prisma.duel.updateMany).not.toHaveBeenCalled();
      });
   });

   describe("lists", () => {
      it("incoming shows the challenger of live pending invites, newest first", async () => {
         vi.mocked(prisma.duel.findMany).mockResolvedValue([
            duelRow(),
         ] as never);

         const items = await listIncomingDuelInvites("bob", NOW);

         expect(items).toEqual([
            {
               duelId: "duel_1",
               title: null,
               durationDays: 2,
               targetSeconds: 10 * H,
               expiresAt: expect.any(Date),
               createdAt: NOW,
               user: alice,
            },
         ]);
         expect(prisma.duel.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
               where: {
                  opponentId: "bob",
                  status: "PENDING",
                  expiresAt: { gt: NOW },
               },
               orderBy: { createdAt: "desc" },
               take: 50,
            })
         );
      });

      it("outgoing shows the opponent", async () => {
         vi.mocked(prisma.duel.findMany).mockResolvedValue([
            duelRow(),
         ] as never);

         const items = await listOutgoingDuelInvites("alice", NOW, 5);

         expect(items[0]?.user).toEqual(bob);
         expect(prisma.duel.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
               where: {
                  challengerId: "alice",
                  status: "PENDING",
                  expiresAt: { gt: NOW },
               },
               take: 5,
            })
         );
      });

      it("returns [] for a blank user without querying", async () => {
         expect(await listIncomingDuelInvites("")).toEqual([]);
         expect(await listOutgoingDuelInvites("")).toEqual([]);
         expect(prisma.duel.findMany).not.toHaveBeenCalled();
      });
   });

   describe("findDuelByChallengeId", () => {
      it("returns null for a blank id without querying", async () => {
         expect(await findDuelByChallengeId("")).toBeNull();
         expect(prisma.duel.findUnique).not.toHaveBeenCalled();
      });

      it("looks the duel up by its arena", async () => {
         vi.mocked(prisma.duel.findUnique).mockResolvedValue(
            duelRow() as never
         );

         const duel = await findDuelByChallengeId("arena_1");

         expect(duel?.id).toBe("duel_1");
         expect(prisma.duel.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({ where: { challengeId: "arena_1" } })
         );
      });
   });
});

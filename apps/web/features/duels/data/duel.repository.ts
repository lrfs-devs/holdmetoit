import { prisma } from "@/core/db";
import { runSerializableTransaction } from "@/core/db/transaction-retry";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import { Prisma } from "@prisma/client";
import {
   decideAcceptDuelInvite,
   decideCancelDuelInvite,
   decideDeclineDuelInvite,
   decideSendDuelInvite,
   shouldExpireDuelInvite,
   type DuelDenialReason,
   type DuelInviteOutcome,
   type DuelInviteRecord,
} from "../domain/duel-invite";
import {
   DUEL_TEAM_COLORS,
   buildDuelChallengeTitle,
   buildDuelTeamNames,
   computeDeclineCooldownEnd,
   computeDuelSchedule,
   DUEL_DECLINE_COOLDOWN_HOURS,
   getWindowDayBounds,
   type DuelTerms,
} from "../domain/duel-terms";
import type { DuelSummary } from "../domain/duel.types";
import { OCCUPYING_PARTICIPANT } from "./duel-reservation";

/**
 * Persistence for 1v1 duels (#159). No business rules live here: every
 * function reads the facts, asks a pure decision function in
 * `../domain/duel-invite` what to do, and applies the answer inside one
 * Serializable transaction (retrying on a concurrent conflict so the domain
 * always decides against current state). No explicit row locks are taken:
 * Serializable isolation already detects conflicting accepts, and a `FOR
 * UPDATE` there surfaces as an unretryable raw-query error (P2010).
 */

export type DuelActionResult =
   | {
        ok: true;
        outcome: DuelInviteOutcome;
        duelId: string;
        /** Only set when an invite was accepted: the arena that was created. */
        challengeId: string | null;
        /** Everything a notification or the UI needs about this duel. */
        duel: DuelSummary;
     }
   | {
        ok: false;
        reason: DuelDenialReason;
        /** Only set for COOLDOWN_ACTIVE. */
        availableAt?: Date;
     };

export interface DuelUserSummary {
   id: string;
   username: string | null;
   displayName: string | null;
   image: string | null;
}

export interface DuelInviteListItem {
   duelId: string;
   title: string | null;
   durationDays: number;
   targetSeconds: number;
   expiresAt: Date;
   createdAt: Date;
   /** The other person: the challenger for incoming, the opponent for outgoing. */
   user: DuelUserSummary;
}

const DEFAULT_LIST_LIMIT = 50;

const userSummarySelect = {
   id: true,
   username: true,
   displayName: true,
   image: true,
} satisfies Prisma.UserSelect;

/** Serializable transaction that retries conflicts from a fresh read. */
function inSerializableTransaction<T>(
   run: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
   return runSerializableTransaction(prisma, run);
}

/** Friends are an ACCEPTED friendship in either direction. */
export async function areAcceptedFriends(
   userA: string,
   userB: string,
   db: Prisma.TransactionClient = prisma
): Promise<boolean> {
   if (!userA || !userB || userA === userB) return false;

   const friendship = await db.friendship.findFirst({
      where: {
         status: "ACCEPTED",
         OR: [
            { senderId: userA, receiverId: userB },
            { senderId: userB, receiverId: userA },
         ],
      },
      select: { id: true },
   });

   return friendship !== null;
}

/**
 * Which of `userIds` already take part in a live challenge that shares a UTC
 * day with `window`. Uses the same day bounds and filters as study-log
 * ingestion, because that is what decides where a day's hours are credited.
 */
export async function findBusyUserIds(
   userIds: readonly string[],
   window: { startAt: Date; endAt: Date },
   db: Prisma.TransactionClient = prisma
): Promise<string[]> {
   const { from, to } = getWindowDayBounds(window);

   const rows = await db.challengeParticipant.findMany({
      where: {
         userId: { in: [...userIds] },
         ...OCCUPYING_PARTICIPANT,
         challenge: {
            isDeleted: false,
            resultsLockedAt: null,
            startAt: { lte: to },
            endAt: { gte: from },
         },
      },
      select: { userId: true },
      distinct: ["userId"],
   });

   return rows.map((row) => row.userId);
}

/** True when a user with this id exists (guards FK errors on new invites). */
export async function userExists(
   userId: string | null | undefined,
   db: Prisma.TransactionClient = prisma
): Promise<boolean> {
   if (!userId) return false;
   const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true },
   });
   return user !== null;
}

function toSummary(
   row: {
      id: string;
      challengerId: string;
      opponentId: string;
      durationDays: number;
      targetSeconds: number;
      title: string | null;
   },
   extra: {
      startAt?: Date | null;
      endAt?: Date | null;
      challengeId?: string | null;
   } = {}
): DuelSummary {
   return {
      id: row.id,
      challengerId: row.challengerId,
      opponentId: row.opponentId,
      durationDays: row.durationDays,
      targetSeconds: row.targetSeconds,
      title: row.title,
      startAt: extra.startAt ?? null,
      endAt: extra.endAt ?? null,
      challengeId: extra.challengeId ?? null,
   };
}

function toInviteRecord(row: {
   challengerId: string;
   opponentId: string;
   status: DuelInviteRecord["status"];
   durationDays: number;
   expiresAt: Date;
}): DuelInviteRecord {
   return {
      challengerId: row.challengerId,
      opponentId: row.opponentId,
      status: row.status,
      durationDays: row.durationDays,
      expiresAt: row.expiresAt,
   };
}

function denial(decision: {
   reason: DuelDenialReason;
   availableAt?: Date;
}): DuelActionResult {
   return decision.availableAt
      ? {
           ok: false,
           reason: decision.reason,
           availableAt: decision.availableAt,
        }
      : { ok: false, reason: decision.reason };
}

/** Sends an invite. `terms` must already be validated with `validateDuelTerms`. */
export async function createDuelInvite(params: {
   challengerId: string;
   opponentId: string;
   terms: DuelTerms;
   now?: Date;
}): Promise<DuelActionResult> {
   const now = params.now ?? new Date();

   return inSerializableTransaction(async (tx) => {
      const [areFriends, pendingBetween, pendingOutgoingCount, lastDecline] =
         await Promise.all([
            areAcceptedFriends(params.challengerId, params.opponentId, tx),
            tx.duel.findFirst({
               where: {
                  status: "PENDING",
                  expiresAt: { gt: now },
                  OR: [
                     {
                        challengerId: params.challengerId,
                        opponentId: params.opponentId,
                     },
                     {
                        challengerId: params.opponentId,
                        opponentId: params.challengerId,
                     },
                  ],
               },
               select: { id: true },
            }),
            tx.duel.count({
               where: {
                  challengerId: params.challengerId,
                  status: "PENDING",
                  expiresAt: { gt: now },
               },
            }),
            tx.duel.findFirst({
               where: {
                  challengerId: params.challengerId,
                  opponentId: params.opponentId,
                  // Cancelling counts too, or re-sending could spam DMs.
                  status: { in: ["DECLINED", "CANCELLED"] },
                  respondedAt: {
                     gt: new Date(
                        now.getTime() -
                           DUEL_DECLINE_COOLDOWN_HOURS * 60 * 60 * 1000
                     ),
                  },
               },
               orderBy: { respondedAt: "desc" },
               select: { respondedAt: true },
            }),
         ]);

      // An expired-but-unswept invite would still hold the pair's unique slot.
      await tx.duel.updateMany({
         where: {
            status: "PENDING",
            expiresAt: { lte: now },
            OR: [
               {
                  challengerId: params.challengerId,
                  opponentId: params.opponentId,
               },
               {
                  challengerId: params.opponentId,
                  opponentId: params.challengerId,
               },
            ],
         },
         data: { status: "EXPIRED", respondedAt: now },
      });

      const decision = decideSendDuelInvite({
         challengerId: params.challengerId,
         opponentId: params.opponentId,
         terms: params.terms,
         areFriends,
         hasPendingInviteBetween: pendingBetween !== null,
         pendingOutgoingCount,
         declineCooldownEndsAt: lastDecline?.respondedAt
            ? computeDeclineCooldownEnd(lastDecline.respondedAt)
            : null,
         now,
      });

      if (!decision.ok) return denial(decision);
      if (decision.mutation.type !== "CREATE") {
         throw new Error("Unexpected mutation for a new duel invite");
      }

      const created = await tx.duel.create({
         data: {
            challengerId: decision.mutation.challengerId,
            opponentId: decision.mutation.opponentId,
            title: decision.mutation.terms.title,
            durationDays: decision.mutation.terms.durationDays,
            targetSeconds: decision.mutation.terms.targetSeconds,
            expiresAt: decision.mutation.expiresAt,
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

      return {
         ok: true,
         outcome: decision.outcome,
         duelId: created.id,
         challengeId: null,
         duel: toSummary(created),
      };
   });
}

/**
 * The opponent accepts. In ONE transaction this re-checks the friendship and
 * availability, then creates the arena: a hostless TEAM_VS_TEAM challenge with
 * two single-member teams (Law L1), both duelists enrolled, and the invite
 * linked to it. Two accepts that would put the same person in overlapping
 * duels conflict under Serializable isolation; the loser retries, sees the
 * person is busy, and is refused.
 */
export async function acceptDuelInvite(params: {
   duelId: string;
   actorId: string;
   now?: Date;
}): Promise<DuelActionResult> {
   const now = params.now ?? new Date();

   return inSerializableTransaction(async (tx) => {
      const duel = await tx.duel.findUnique({
         where: { id: params.duelId },
         include: {
            challenger: { select: userSummarySelect },
            opponent: { select: userSummarySelect },
         },
      });
      const invite = duel ? toInviteRecord(duel) : null;

      // Read the facts the rules need, whoever is asking; the pure decision
      // below decides what the caller is allowed to know.
      const [areFriends, busyUserIds] = invite
         ? await Promise.all([
              areAcceptedFriends(invite.challengerId, invite.opponentId, tx),
              findBusyUserIds(
                 [invite.challengerId, invite.opponentId],
                 computeDuelSchedule(now, invite.durationDays),
                 tx
              ),
           ])
         : [false, [] as string[]];

      const decision = decideAcceptDuelInvite({
         actorId: params.actorId,
         invite,
         areFriends,
         busyUserIds,
         now,
      });

      if (!decision.ok) {
         // Persist the expiry so the stale invite stops holding the pair's slot.
         if (decision.reason === "EXPIRED" && duel) {
            await tx.duel.update({
               where: { id: duel.id },
               data: { status: "EXPIRED", respondedAt: now },
            });
         }
         return { ok: false, reason: decision.reason };
      }
      if (decision.mutation.type !== "ACCEPT" || !duel) {
         throw new Error("Unexpected mutation for an accepted duel invite");
      }

      const { schedule } = decision.mutation;
      const teamNames = buildDuelTeamNames(duel.challenger, duel.opponent);
      const title = buildDuelChallengeTitle(duel.title, teamNames);

      const arena = await tx.challenge.create({
         data: {
            title,
            format: "TEAM_VS_TEAM",
            startAt: schedule.startAt,
            endAt: schedule.endAt,
            // Duels are hostless: nobody moderates a friendly head-to-head.
            hostId: null,
            rewardCoins: 0,
            isBettingEnabled: false,
            // Extra hours must count head-to-head. Capping at target would turn
            // almost every duel into a draw.
            lockedCapChallengeHoursAtTarget: false,
            teams: {
               create: [
                  {
                     name: teamNames[0],
                     color: DUEL_TEAM_COLORS[0],
                     maxMembers: 1,
                     sortOrder: 0,
                  },
                  {
                     name: teamNames[1],
                     color: DUEL_TEAM_COLORS[1],
                     maxMembers: 1,
                     sortOrder: 1,
                  },
               ],
            },
         },
         include: { teams: { orderBy: { sortOrder: "asc" } } },
      });

      const [challengerTeam, opponentTeam] = arena.teams;
      if (!challengerTeam || !opponentTeam) {
         throw new Error("Duel arena was created without its two teams");
      }

      await tx.challengeParticipant.createMany({
         data: [
            {
               challengeId: arena.id,
               userId: duel.challengerId,
               teamId: challengerTeam.id,
               targetSeconds: duel.targetSeconds,
            },
            {
               challengeId: arena.id,
               userId: duel.opponentId,
               teamId: opponentTeam.id,
               targetSeconds: duel.targetSeconds,
            },
         ],
      });

      await tx.duel.update({
         where: { id: duel.id },
         data: {
            status: "ACCEPTED",
            respondedAt: decision.mutation.respondedAt,
            challengeId: arena.id,
         },
      });

      await recordAuditEvent(
         {
            actorId: duel.opponentId,
            actorUsername: duel.opponent.username ?? duel.opponent.id,
            actorDisplayName: duel.opponent.displayName ?? null,
            actionType: "CHALLENGE_CREATED",
            targetEntityId: arena.id,
            targetEntityType: "CHALLENGE",
            targetEntityName: arena.title,
            challengeId: arena.id,
            newValue: {
               title: arena.title,
               format: arena.format,
               teamsCount: arena.teams.length,
               duelId: duel.id,
            },
            auditReason: "1v1 duel accepted (arena created)",
         },
         { transactionClient: tx }
      );

      return {
         ok: true,
         outcome: decision.outcome,
         duelId: duel.id,
         challengeId: arena.id,
         duel: toSummary(duel, {
            startAt: schedule.startAt,
            endAt: schedule.endAt,
            challengeId: arena.id,
         }),
      };
   });
}

async function closeInvite(
   params: { duelId: string; actorId: string; now?: Date },
   decide: typeof decideDeclineDuelInvite | typeof decideCancelDuelInvite
): Promise<DuelActionResult> {
   const now = params.now ?? new Date();

   return inSerializableTransaction(async (tx) => {
      const duel = await tx.duel.findUnique({ where: { id: params.duelId } });
      const decision = decide({
         actorId: params.actorId,
         invite: duel ? toInviteRecord(duel) : null,
         now,
      });

      if (!decision.ok) return { ok: false, reason: decision.reason };
      if (decision.mutation.type !== "CLOSE" || !duel) {
         throw new Error("Unexpected mutation when closing a duel invite");
      }

      await tx.duel.update({
         where: { id: duel.id },
         data: {
            status: decision.mutation.status,
            respondedAt: decision.mutation.respondedAt,
         },
      });

      return {
         ok: true,
         outcome: decision.outcome,
         duelId: duel.id,
         challengeId: null,
         duel: toSummary(duel),
      };
   });
}

/** The opponent declines a pending invite. */
export function declineDuelInvite(params: {
   duelId: string;
   actorId: string;
   now?: Date;
}): Promise<DuelActionResult> {
   return closeInvite(params, decideDeclineDuelInvite);
}

/** The challenger withdraws their pending invite. */
export function cancelDuelInvite(params: {
   duelId: string;
   actorId: string;
   now?: Date;
}): Promise<DuelActionResult> {
   return closeInvite(params, decideCancelDuelInvite);
}

/** Sweeps unanswered invites past their expiry to EXPIRED. Returns the count. */
export async function expireStaleDuelInvites(
   now: Date = new Date()
): Promise<number> {
   const stale = await prisma.duel.findMany({
      where: { status: "PENDING", expiresAt: { lte: now } },
      select: { id: true, status: true, expiresAt: true },
   });
   const ids = stale
      .filter((invite) => shouldExpireDuelInvite(invite, now))
      .map((invite) => invite.id);
   if (ids.length === 0) return 0;

   const result = await prisma.duel.updateMany({
      where: { id: { in: ids }, status: "PENDING" },
      data: { status: "EXPIRED", respondedAt: now },
   });
   return result.count;
}

/** Pending invites other people sent to `userId`, newest first. */
export async function listIncomingDuelInvites(
   userId: string,
   now: Date = new Date(),
   limit: number = DEFAULT_LIST_LIMIT
): Promise<DuelInviteListItem[]> {
   if (!userId) return [];

   const rows = await prisma.duel.findMany({
      where: { opponentId: userId, status: "PENDING", expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: { challenger: { select: userSummarySelect } },
   });

   return rows.map((row) => ({
      duelId: row.id,
      title: row.title,
      durationDays: row.durationDays,
      targetSeconds: row.targetSeconds,
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
      user: row.challenger,
   }));
}

/** Pending invites `userId` has sent, newest first. */
export async function listOutgoingDuelInvites(
   userId: string,
   now: Date = new Date(),
   limit: number = DEFAULT_LIST_LIMIT
): Promise<DuelInviteListItem[]> {
   if (!userId) return [];

   const rows = await prisma.duel.findMany({
      where: {
         challengerId: userId,
         status: "PENDING",
         expiresAt: { gt: now },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: { opponent: { select: userSummarySelect } },
   });

   return rows.map((row) => ({
      duelId: row.id,
      title: row.title,
      durationDays: row.durationDays,
      targetSeconds: row.targetSeconds,
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
      user: row.opponent,
   }));
}

/** Who sent this invite, if `opponentId` is the one it was sent to. */
export async function findDuelChallengerId(
   duelId: string,
   opponentId: string
): Promise<string | null> {
   const duel = await prisma.duel.findFirst({
      where: { id: duelId, opponentId },
      select: { challengerId: true },
   });
   return duel?.challengerId ?? null;
}

/** The duel (if any) whose arena is this challenge. */
export async function findDuelByChallengeId(challengeId: string) {
   if (!challengeId) return null;
   return prisma.duel.findUnique({
      where: { challengeId },
      include: {
         challenger: { select: userSummarySelect },
         opponent: { select: userSummarySelect },
      },
   });
}

import type { Prisma } from "@prisma/client";
import { DomainError } from "@/core/errors/domain/client-error";
import { getWindowDayBounds } from "../domain/duel-terms";

/**
 * Participant rows that still occupy their days. A forfeit does not free a
 * duelist: an unsettled duel holds both of them until it is locked.
 */
export const OCCUPYING_PARTICIPANT = {
   OR: [{ isWithdrawn: false }, { challenge: { duel: { isNot: null } } }],
} satisfies Prisma.ChallengeParticipantWhereInput;

/**
 * Study hours are credited to one challenge per day, so an unsettled duel
 * reserves its UTC days: neither duelist may join another challenge that
 * shares one. Call inside the enrolling transaction.
 */
export async function assertNoDuelReservation(
   tx: Prisma.TransactionClient,
   userId: string,
   window: { startAt: Date; endAt: Date }
) {
   if (!tx.duel) return;

   const { from, to } = getWindowDayBounds(window);
   const reserved = await tx.duel.findFirst({
      where: {
         status: "ACCEPTED",
         challenge: {
            isDeleted: false,
            resultsLockedAt: null,
            startAt: { lte: to },
            endAt: { gte: from },
            participants: { some: { userId } },
         },
      },
      select: { id: true },
   });

   if (reserved) {
      throw new DomainError(
         "This challenge overlaps an active duel. Join after the duel is settled.",
         "DUEL_SCHEDULE_CONFLICT"
      );
   }
}

/**
 * Guards a change that puts an existing challenge onto new days (date edit,
 * kickoff, unlock). Enrollment checks cannot see these, so everyone already
 * enrolled is re-checked. Call inside a Serializable transaction.
 */
export async function assertNoDuelScheduleConflict(
   tx: Prisma.TransactionClient,
   challengeId: string,
   window: { startAt: Date; endAt: Date }
) {
   if (!tx.duel) return;

   const { from, to } = getWindowDayBounds(window);
   const otherUnsettled = {
      id: { not: challengeId },
      isDeleted: false,
      resultsLockedAt: null,
      startAt: { lte: to },
      endAt: { gte: from },
   };
   const duel = await tx.duel.findUnique({
      where: { challengeId },
      select: { challengerId: true, opponentId: true },
   });

   if (duel) {
      // A duel may not share a day with any other challenge of its players.
      const clash = await tx.challengeParticipant.findFirst({
         where: {
            userId: { in: [duel.challengerId, duel.opponentId] },
            challenge: otherUnsettled,
            ...OCCUPYING_PARTICIPANT,
         },
         select: { id: true },
      });
      if (clash) {
         throw new DomainError(
            "A duelist is in another challenge that shares these days.",
            "DUEL_SCHEDULE_CONFLICT"
         );
      }
      return;
   }

   const enrolled = await tx.challengeParticipant.findMany({
      where: { challengeId, isWithdrawn: false },
      select: { userId: true },
   });
   if (!enrolled?.length) return;

   const reserved = await tx.duel.findFirst({
      where: {
         status: "ACCEPTED",
         challenge: {
            ...otherUnsettled,
            participants: {
               some: { userId: { in: enrolled.map((row) => row.userId) } },
            },
         },
      },
      select: { id: true },
   });
   if (reserved) {
      throw new DomainError(
         "An enrolled player has an active duel on these days.",
         "DUEL_SCHEDULE_CONFLICT"
      );
   }
}

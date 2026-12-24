import type { Prisma } from "@prisma/client";
import { getWindowDayBounds } from "../domain/duel-terms";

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
            participants: { some: { userId, isWithdrawn: false } },
         },
      },
      select: { id: true },
   });

   if (reserved) {
      throw new Error(
         "This challenge overlaps an active duel. Join after the duel is settled."
      );
   }
}

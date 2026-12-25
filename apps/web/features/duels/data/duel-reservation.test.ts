import type { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
   assertNoDuelReservation,
   assertNoDuelScheduleConflict,
} from "./duel-reservation";

const window = {
   startAt: new Date("2026-12-20T12:00:00Z"),
   endAt: new Date("2026-12-22T12:00:00Z"),
};

function txReturning(row: { id: string } | null) {
   const findFirst = vi.fn(async () => row);
   return {
      findFirst,
      tx: { duel: { findFirst } } as unknown as Prisma.TransactionClient,
   };
}

describe("assertNoDuelReservation", () => {
   it("rejects enrollment while an unsettled duel shares a day", async () => {
      const { tx } = txReturning({ id: "d_1" });

      await expect(assertNoDuelReservation(tx, "u_1", window)).rejects.toThrow(
         "overlaps an active duel"
      );
   });

   it("matches on whole UTC days", async () => {
      const { tx, findFirst } = txReturning(null);

      await assertNoDuelReservation(tx, "u_1", window);

      expect(findFirst).toHaveBeenCalledWith(
         expect.objectContaining({
            where: expect.objectContaining({
               challenge: expect.objectContaining({
                  startAt: { lte: new Date("2026-12-22T23:59:59.999Z") },
                  endAt: { gte: new Date("2026-12-20T00:00:00.000Z") },
               }),
            }),
         })
      );
   });

   it("keeps the reservation after a duelist withdraws", async () => {
      const { tx, findFirst } = txReturning(null);

      await assertNoDuelReservation(tx, "u_1", window);

      expect(JSON.stringify(findFirst.mock.calls[0])).not.toContain(
         "isWithdrawn"
      );
   });
});

describe("assertNoDuelScheduleConflict", () => {
   function scheduleTx(options: {
      isDuel: boolean;
      clash: { id: string } | null;
   }) {
      return {
         duel: {
            findUnique: vi.fn(async () =>
               options.isDuel
                  ? { challengerId: "u_1", opponentId: "u_2" }
                  : null
            ),
            findFirst: vi.fn(async () => options.clash),
         },
         challengeParticipant: {
            findMany: vi.fn(async () => [{ userId: "u_1" }]),
            findFirst: vi.fn(async () => options.clash),
         },
      } as unknown as Prisma.TransactionClient;
   }

   it.each([
      [false, "active duel on these days"],
      [true, "another challenge"],
   ])("rejects an overlap (duel arena: %s)", async (isDuel, message) => {
      const tx = scheduleTx({ isDuel, clash: { id: "x" } });

      await expect(
         assertNoDuelScheduleConflict(tx, "c_1", window)
      ).rejects.toThrow(message);
   });

   it.each([false, true])(
      "allows free days (duel arena: %s)",
      async (isDuel) => {
         const tx = scheduleTx({ isDuel, clash: null });

         await expect(
            assertNoDuelScheduleConflict(tx, "c_1", window)
         ).resolves.toBeUndefined();
      }
   );
});

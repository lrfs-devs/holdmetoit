import type { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { assertNoDuelReservation } from "./duel-reservation";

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
});

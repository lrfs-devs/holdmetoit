import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
   isRetryableTransactionError,
   runSerializableTransaction,
} from "./transaction-retry";

function known(code: string, meta?: Record<string, unknown>) {
   return new Prisma.PrismaClientKnownRequestError("boom", {
      code,
      clientVersion: "test",
      meta,
   });
}

/** Mirrors the unwrapped error the pg driver adapter throws when COMMIT fails. */
class DriverAdapterError extends Error {
   constructor(public cause: unknown) {
      super("adapter error");
      this.name = "DriverAdapterError";
   }
}

const adapterMeta = (cause: Record<string, unknown>) => ({
   driverAdapterError: { name: "DriverAdapterError", cause },
});

describe("isRetryableTransactionError", () => {
   describe("retries transient transaction conflicts", () => {
      it.each([
         ["a unique violation (P2002)", known("P2002")],
         ["a statement-level write conflict (P2034)", known("P2034")],
         [
            "a commit-time conflict reported as P2039 (write conflict kind)",
            known(
               "P2039",
               adapterMeta({
                  kind: "TransactionWriteConflict",
                  originalCode: "40001",
               })
            ),
         ],
         [
            "P2039 carrying a serialization failure code",
            known("P2039", adapterMeta({ originalCode: "40001" })),
         ],
         [
            "P2039 carrying a deadlock code",
            known("P2039", adapterMeta({ originalCode: "40P01" })),
         ],
         [
            "P2039 for an already-aborted transaction (25P02)",
            known("P2039", adapterMeta({ originalCode: "25P02" })),
         ],
         [
            "a raw-query serialization failure (P2010 meta.code)",
            known("P2010", { code: "40001" }),
         ],
         [
            "a raw-query failure that only names the code in its message",
            new Prisma.PrismaClientKnownRequestError(
               "Raw query failed. Code: `40001`. could not serialize access",
               { code: "P2010", clientVersion: "test" }
            ),
         ],
         [
            "an unwrapped adapter error (write conflict kind)",
            new DriverAdapterError({
               kind: "TransactionWriteConflict",
               originalCode: "40001",
            }),
         ],
         [
            "an unwrapped adapter error with only the Postgres code",
            new DriverAdapterError({ originalCode: "25P02" }),
         ],
      ])("%s", (_label, error) => {
         expect(isRetryableTransactionError(error)).toBe(true);
      });
   });

   describe("does not retry anything else", () => {
      it.each([
         ["a plain Error", new Error("nope")],
         ["a string", "P2034"],
         ["null", null],
         ["undefined", undefined],
         ["a number", 40001],
         ["a missing record (P2025)", known("P2025")],
         ["a foreign key failure (P2003)", known("P2003")],
         ["P2039 with no adapter detail", known("P2039")],
         [
            "P2039 from an unrelated cause",
            known(
               "P2039",
               adapterMeta({
                  kind: "UniqueConstraintViolation",
                  originalCode: "23505",
               })
            ),
         ],
         [
            "a raw-query failure with another code",
            known("P2010", { code: "23505" }),
         ],
         [
            "an unwrapped adapter error from an unrelated cause",
            new DriverAdapterError({
               kind: "ConnectionClosed",
               originalCode: "08006",
            }),
         ],
         [
            "an unwrapped adapter error with no cause",
            new DriverAdapterError(undefined),
         ],
         [
            "a lookalike that is not a DriverAdapterError",
            Object.assign(new Error("x"), {
               cause: { kind: "TransactionWriteConflict" },
            }),
         ],
      ])("%s", (_label, error) => {
         expect(isRetryableTransactionError(error)).toBe(false);
      });
   });
});

describe("runSerializableTransaction", () => {
   const run = vi.fn();

   function clientThatFailsWith(errors: unknown[], result = "done") {
      const queue = [...errors];
      const $transaction = vi.fn(async (callback: (tx: never) => unknown) => {
         const error = queue.shift();
         if (error !== undefined) throw error;
         return callback({} as never);
      });
      return { $transaction } as unknown as Parameters<
         typeof runSerializableTransaction
      >[0] & { $transaction: typeof $transaction };
   }

   it("runs once and returns the callback's value when nothing conflicts", async () => {
      run.mockResolvedValue("done");
      const client = clientThatFailsWith([]);

      await expect(runSerializableTransaction(client, run)).resolves.toBe(
         "done"
      );
      expect(client.$transaction).toHaveBeenCalledTimes(1);
   });

   it("always asks for Serializable isolation", async () => {
      run.mockResolvedValue(1);
      const client = clientThatFailsWith([]);

      await runSerializableTransaction(client, run);

      expect(client.$transaction).toHaveBeenCalledWith(run, {
         isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
   });

   it("retries conflicts, from a fresh transaction each time, until it succeeds", async () => {
      run.mockResolvedValue("done");
      const client = clientThatFailsWith([
         known("P2034"),
         new DriverAdapterError({ kind: "TransactionWriteConflict" }),
         known("P2039", adapterMeta({ originalCode: "25P02" })),
      ]);

      await expect(
         runSerializableTransaction(client, run, { backoffMs: 0 })
      ).resolves.toBe("done");
      expect(client.$transaction).toHaveBeenCalledTimes(4);
   });

   it("gives up after the default 6 attempts and rethrows the last conflict", async () => {
      const last = known("P2034");
      const client = clientThatFailsWith([
         known("P2034"),
         known("P2034"),
         known("P2034"),
         known("P2034"),
         known("P2034"),
         last,
      ]);

      await expect(
         runSerializableTransaction(client, run, { backoffMs: 0 })
      ).rejects.toBe(last);
      expect(client.$transaction).toHaveBeenCalledTimes(6);
   });

   it("honours a custom attempt limit", async () => {
      const client = clientThatFailsWith([
         known("P2034"),
         known("P2034"),
         known("P2034"),
      ]);

      await expect(
         runSerializableTransaction(client, run, {
            maxAttempts: 2,
            backoffMs: 0,
         })
      ).rejects.toMatchObject({ code: "P2034" });
      expect(client.$transaction).toHaveBeenCalledTimes(2);
   });

   it("does not retry an error that is not a conflict", async () => {
      const failure = new Error("connection lost");
      const client = clientThatFailsWith([failure]);

      await expect(
         runSerializableTransaction(client, run, { backoffMs: 0 })
      ).rejects.toBe(failure);
      expect(client.$transaction).toHaveBeenCalledTimes(1);
   });

   it("does not wait after the final failed attempt: it gives up straight away", async () => {
      vi.useFakeTimers();
      vi.spyOn(Math, "random").mockReturnValue(1);
      const client = clientThatFailsWith([known("P2034"), known("P2034")]);

      const pending = runSerializableTransaction(client, run, {
         maxAttempts: 2,
         backoffMs: 100,
      });
      let settled = false;
      pending.catch(() => {
         settled = true;
      });

      // Only the single wait BETWEEN attempt 1 and 2 (100ms) may be spent.
      await vi.advanceTimersByTimeAsync(100);

      expect(client.$transaction).toHaveBeenCalledTimes(2);
      expect(settled).toBe(true);
      expect(vi.getTimerCount()).toBe(0);

      vi.useRealTimers();
      vi.restoreAllMocks();
   });

   it("waits a growing, jittered time between attempts", async () => {
      vi.useFakeTimers();
      vi.spyOn(Math, "random").mockReturnValue(1);
      const client = clientThatFailsWith([known("P2034"), known("P2034")]);
      run.mockResolvedValue("done");

      const pending = runSerializableTransaction(client, run, {
         maxAttempts: 3,
         backoffMs: 100,
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(client.$transaction).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(99); // first wait is 100 * 1
      expect(client.$transaction).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(client.$transaction).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(200); // second wait grows to 100 * 2
      await expect(pending).resolves.toBe("done");
      expect(client.$transaction).toHaveBeenCalledTimes(3);

      vi.useRealTimers();
      vi.restoreAllMocks();
   });
});

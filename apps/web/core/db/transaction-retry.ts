import { Prisma, type PrismaClient } from "@prisma/client";

/**
 * Retry helper for Serializable interactive transactions.
 *
 * Under Serializable isolation Postgres may abort a transaction with a
 * serialization failure (`40001`) or deadlock (`40P01`) whenever two
 * transactions conflict. That is the database working as designed: the caller
 * must simply run the transaction again against fresh state. With the `pg`
 * driver adapter the same failure reaches us in several shapes depending on
 * WHEN it fires:
 *
 * - `P2034` when a statement hits the conflict;
 * - `P2039` ("failed to commit") when it fires at COMMIT, with the adapter
 *   error under `meta.driverAdapterError`;
 * - a raw, unwrapped `DriverAdapterError` when COMMIT fails outside a query;
 * - `P2010` for the same failure inside a raw query;
 * - `25P02` ("transaction is aborted") when an earlier conflict was swallowed
 *   by a catch block inside the transaction.
 *
 * A unique violation (`P2002`) is retried too: when two requests race to
 * create the same row, the retry re-reads and lets the domain rules answer.
 */

const RETRYABLE_PRISMA_CODES = new Set(["P2002", "P2034"]);
// 40001 serialization failure, 40P01 deadlock, 25P02 "transaction is aborted".
// 25P02 appears when an EARLIER statement in the same transaction failed and
// the failure was caught and swallowed in application code (e.g. a "non-
// critical" lookup inside `recordAuditEvent`); the next statement then reports
// the aborted state instead of the original conflict. A fresh attempt re-runs
// everything cleanly, so it is retried like the conflict it hides.
const RETRYABLE_PG_CODES = new Set(["40001", "40P01", "25P02"]);
const RETRYABLE_ADAPTER_KINDS = new Set(["TransactionWriteConflict"]);

interface AdapterCause {
   kind?: unknown;
   originalCode?: unknown;
}

function isRetryableAdapterCause(cause: unknown): boolean {
   if (typeof cause !== "object" || cause === null) return false;
   const { kind, originalCode } = cause as AdapterCause;
   return (
      (typeof kind === "string" && RETRYABLE_ADAPTER_KINDS.has(kind)) ||
      (typeof originalCode === "string" && RETRYABLE_PG_CODES.has(originalCode))
   );
}

/** True when `error` is a transient transaction conflict worth retrying. */
export function isRetryableTransactionError(error: unknown): boolean {
   if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (RETRYABLE_PRISMA_CODES.has(error.code)) return true;

      const meta = error.meta as
         | { driverAdapterError?: { cause?: unknown }; code?: unknown }
         | undefined;

      if (error.code === "P2039") {
         return isRetryableAdapterCause(meta?.driverAdapterError?.cause);
      }
      if (error.code === "P2010") {
         return (
            (typeof meta?.code === "string" &&
               RETRYABLE_PG_CODES.has(meta.code)) ||
            /\b(40001|40P01|25P02)\b/.test(error.message)
         );
      }
      return false;
   }

   // An unwrapped adapter error (class lives in @prisma/driver-adapter-utils,
   // so match by name rather than importing an internal package).
   if (
      typeof error === "object" &&
      error !== null &&
      (error as { name?: unknown }).name === "DriverAdapterError"
   ) {
      return isRetryableAdapterCause((error as { cause?: unknown }).cause);
   }

   return false;
}

export interface SerializableRetryOptions {
   /** Total tries including the first. Defaults to 6. */
   maxAttempts?: number;
   /** Base for the jittered wait between tries, in ms. Defaults to 15. */
   backoffMs?: number;
}

const sleep = (ms: number) =>
   new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs `run` in a Serializable transaction, retrying conflicts from a fresh
 * read each time (with a short jittered, growing wait so a burst of
 * conflicting requests spreads out). Non-conflict errors are rethrown
 * immediately; after `maxAttempts` the last conflict is rethrown.
 */
export async function runSerializableTransaction<T>(
   client: Pick<PrismaClient, "$transaction">,
   run: (tx: Prisma.TransactionClient) => Promise<T>,
   options: SerializableRetryOptions = {}
): Promise<T> {
   const maxAttempts = options.maxAttempts ?? 6;
   const backoffMs = options.backoffMs ?? 15;
   let lastError: unknown;

   for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
         return await client.$transaction(run, {
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
         });
      } catch (error) {
         if (!isRetryableTransactionError(error)) throw error;
         lastError = error;
         if (attempt < maxAttempts) {
            await sleep(Math.random() * backoffMs * attempt);
         }
      }
   }

   throw lastError;
}

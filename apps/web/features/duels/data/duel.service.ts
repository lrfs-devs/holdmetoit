import { createLogger, logEvents } from "@/core/observability/logger";
import { notifyDuelResult } from "./duel-notifier";
import {
   acceptDuelInvite,
   cancelDuelInvite,
   createDuelInvite,
   declineDuelInvite,
   type DuelActionResult,
} from "./duel.repository";

const logger = createLogger("duels");

/** Upper bound on how long a slow Discord call may delay the user's action. */
export const DUEL_NOTIFICATION_TIMEOUT_MS = 3000;

async function deliverNotification(result: DuelActionResult) {
   if (!result.ok) return;

   let timer: ReturnType<typeof setTimeout> | undefined;
   try {
      await Promise.race([
         notifyDuelResult(result),
         new Promise<void>((resolve) => {
            timer = setTimeout(() => {
               logger.warn(logEvents.duelNotificationTimedOut, {
                  context: {
                     duelId: result.duelId,
                     timeoutMs: DUEL_NOTIFICATION_TIMEOUT_MS,
                  },
               });
               resolve();
            }, DUEL_NOTIFICATION_TIMEOUT_MS);
         }),
      ]);
   } catch {
      // notifyDuelResult never throws; this is defence in depth so a
      // notification bug can never fail a duel action that already committed.
   } finally {
      if (timer) clearTimeout(timer);
   }
}

/**
 * The entry points server actions call. Each one runs the repository action
 * atomically and, only AFTER it has committed, sends any DM the outcome calls
 * for. Denied results never notify, and a slow or failing Discord call never
 * changes the result.
 */
async function withNotification(
   run: () => Promise<DuelActionResult>
): Promise<DuelActionResult> {
   const result = await run();
   await deliverNotification(result);
   return result;
}

export function sendDuelInvite(
   params: Parameters<typeof createDuelInvite>[0]
): Promise<DuelActionResult> {
   return withNotification(() => createDuelInvite(params));
}

export function acceptDuel(
   params: Parameters<typeof acceptDuelInvite>[0]
): Promise<DuelActionResult> {
   return withNotification(() => acceptDuelInvite(params));
}

export function declineDuel(
   params: Parameters<typeof declineDuelInvite>[0]
): Promise<DuelActionResult> {
   return withNotification(() => declineDuelInvite(params));
}

export function cancelDuel(
   params: Parameters<typeof cancelDuelInvite>[0]
): Promise<DuelActionResult> {
   return withNotification(() => cancelDuelInvite(params));
}

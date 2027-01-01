import { createLogger, logEvents } from "@/core/observability/logger";
import type {
   FriendshipDecision,
   FriendshipRecord,
} from "../domain/friendship.types";
import { notifyFriendshipDecision } from "./friendship-notifier";
import {
   runFriendshipAction,
   type FriendshipActionContext,
} from "./friendship.repository";

const logger = createLogger("friends");

/** Upper bound on how long a slow Discord call may delay the user's action. */
export const NOTIFICATION_TIMEOUT_MS = 3000;

async function deliverNotification(decision: FriendshipDecision) {
   let timer: ReturnType<typeof setTimeout> | undefined;
   try {
      await Promise.race([
         notifyFriendshipDecision(decision),
         new Promise<void>((resolve) => {
            timer = setTimeout(() => {
               logger.warn(logEvents.friendNotificationTimedOut, {
                  context: { timeoutMs: NOTIFICATION_TIMEOUT_MS },
               });
               resolve();
            }, NOTIFICATION_TIMEOUT_MS);
         }),
      ]);
   } catch {
      // notifyFriendshipDecision never throws; this is defence in depth so a
      // notification bug can never fail a friend action that already committed.
   } finally {
      if (timer) clearTimeout(timer);
   }
}

/**
 * The entry point server actions should call for every friendship action.
 *
 * 1. Runs the decision atomically (see `runFriendshipAction`).
 * 2. Only AFTER the transaction commits, sends any notification the decision
 *    calls for (request received / request accepted). Denied decisions never
 *    notify, and a slow or failing Discord call never changes the result.
 */
export async function performFriendshipAction(
   pair: { userId: string; otherUserId: string },
   decide: (
      existing: FriendshipRecord | null,
      context: FriendshipActionContext
   ) => FriendshipDecision,
   options?: { countPendingOutgoing?: boolean }
): Promise<FriendshipDecision> {
   const decision = await runFriendshipAction(pair, decide, options);
   if (decision.ok) {
      await deliverNotification(decision);
   }
   return decision;
}

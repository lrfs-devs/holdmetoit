import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
   NOTIFICATION_TIMEOUT_MS,
   performFriendshipAction,
} from "./friendship.service";
import { notifyFriendshipDecision } from "./friendship-notifier";
import { runFriendshipAction } from "./friendship.repository";
import type { FriendshipDecision } from "../domain/friendship.types";

const log = vi.hoisted(() => ({
   debug: vi.fn(),
   info: vi.fn(),
   warn: vi.fn(),
   error: vi.fn(),
}));

vi.mock("./friendship.repository", () => ({ runFriendshipAction: vi.fn() }));
vi.mock("./friendship-notifier", () => ({ notifyFriendshipDecision: vi.fn() }));
vi.mock("@/core/observability/logger", () => ({
   createLogger: () => log,
   logEvents: { friendNotificationTimedOut: "friends.notification_timed_out" },
}));

const pair = { userId: "alice", otherUserId: "bob" };
const decide = vi.fn();
const allowed: FriendshipDecision = {
   ok: true,
   outcome: "REQUEST_SENT",
   mutation: {
      type: "CREATE",
      senderId: "alice",
      receiverId: "bob",
      status: "PENDING",
   },
};

describe("performFriendshipAction", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(notifyFriendshipDecision).mockResolvedValue({
         status: "SENT",
         kind: "REQUEST_RECEIVED",
      });
   });

   afterEach(() => {
      vi.useRealTimers();
   });

   it("runs the action, then notifies for an allowed decision", async () => {
      vi.mocked(runFriendshipAction).mockResolvedValue(allowed);

      const result = await performFriendshipAction(pair, decide);

      expect(result).toBe(allowed);
      expect(runFriendshipAction).toHaveBeenCalledWith(pair, decide, undefined);
      expect(notifyFriendshipDecision).toHaveBeenCalledWith(allowed);
   });

   it("passes the in-transaction read options through to the repository", async () => {
      vi.mocked(runFriendshipAction).mockResolvedValue(allowed);

      await performFriendshipAction(pair, decide, {
         countPendingOutgoing: true,
      });

      expect(runFriendshipAction).toHaveBeenCalledWith(pair, decide, {
         countPendingOutgoing: true,
      });
   });

   it("notifies only after the transaction has committed", async () => {
      const order: string[] = [];
      vi.mocked(runFriendshipAction).mockImplementation(async () => {
         order.push("transaction");
         return allowed;
      });
      vi.mocked(notifyFriendshipDecision).mockImplementation(async () => {
         order.push("notify");
         return { status: "SENT", kind: "REQUEST_RECEIVED" };
      });

      await performFriendshipAction(pair, decide);

      expect(order).toEqual(["transaction", "notify"]);
   });

   it("does not notify when the decision is denied", async () => {
      const denied: FriendshipDecision = {
         ok: false,
         reason: "ALREADY_PENDING",
      };
      vi.mocked(runFriendshipAction).mockResolvedValue(denied);

      expect(await performFriendshipAction(pair, decide)).toBe(denied);
      expect(notifyFriendshipDecision).not.toHaveBeenCalled();
   });

   it("does not notify (and rethrows) when the transaction fails", async () => {
      vi.mocked(runFriendshipAction).mockRejectedValue(new Error("db down"));

      await expect(performFriendshipAction(pair, decide)).rejects.toThrow(
         "db down"
      );
      expect(notifyFriendshipDecision).not.toHaveBeenCalled();
   });

   it("still returns the decision if the notifier throws unexpectedly", async () => {
      vi.mocked(runFriendshipAction).mockResolvedValue(allowed);
      vi.mocked(notifyFriendshipDecision).mockRejectedValue(new Error("bug"));

      expect(await performFriendshipAction(pair, decide)).toBe(allowed);
   });

   it("stops waiting on a slow Discord call after the timeout", async () => {
      vi.useFakeTimers();
      vi.mocked(runFriendshipAction).mockResolvedValue(allowed);
      vi.mocked(notifyFriendshipDecision).mockReturnValue(
         new Promise(() => {}) // never resolves
      );

      const pending = performFriendshipAction(pair, decide);
      await vi.advanceTimersByTimeAsync(NOTIFICATION_TIMEOUT_MS);

      await expect(pending).resolves.toBe(allowed);
      expect(log.warn).toHaveBeenCalledWith(
         "friends.notification_timed_out",
         expect.any(Object)
      );
   });

   it("does not log a timeout when the notifier finishes in time", async () => {
      vi.mocked(runFriendshipAction).mockResolvedValue(allowed);

      await performFriendshipAction(pair, decide);

      expect(log.warn).not.toHaveBeenCalled();
   });
});

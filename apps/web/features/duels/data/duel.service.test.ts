import {
   afterEach,
   beforeEach,
   describe,
   expect,
   it,
   vi,
   type Mock,
} from "vitest";
import { notifyDuelResult } from "./duel-notifier";
import {
   acceptDuelInvite,
   cancelDuelInvite,
   createDuelInvite,
   declineDuelInvite,
   type DuelActionResult,
} from "./duel.repository";
import {
   DUEL_NOTIFICATION_TIMEOUT_MS,
   acceptDuel,
   cancelDuel,
   declineDuel,
   sendDuelInvite,
} from "./duel.service";

const log = vi.hoisted(() => ({
   debug: vi.fn(),
   info: vi.fn(),
   warn: vi.fn(),
   error: vi.fn(),
}));

vi.mock("./duel.repository", () => ({
   createDuelInvite: vi.fn(),
   acceptDuelInvite: vi.fn(),
   declineDuelInvite: vi.fn(),
   cancelDuelInvite: vi.fn(),
}));
vi.mock("./duel-notifier", () => ({ notifyDuelResult: vi.fn() }));
vi.mock("@/core/observability/logger", () => ({
   createLogger: () => log,
   logEvents: { duelNotificationTimedOut: "duels.notification_timed_out" },
}));

const allowed: DuelActionResult = {
   ok: true,
   outcome: "INVITED",
   duelId: "duel_1",
   challengeId: null,
   duel: {
      id: "duel_1",
      challengerId: "alice",
      opponentId: "bob",
      durationDays: 2,
      targetSeconds: 36000,
      title: null,
      startAt: null,
      endAt: null,
      challengeId: null,
   },
};
const denied: DuelActionResult = { ok: false, reason: "NOT_FRIENDS" };

const params = { duelId: "duel_1", actorId: "bob" };
const inviteParams = {
   challengerId: "alice",
   opponentId: "bob",
   terms: { durationDays: 2, targetSeconds: 36000, title: null },
};

describe("duel service", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(notifyDuelResult).mockResolvedValue({
         status: "SENT",
         kind: "INVITE_RECEIVED",
      });
   });

   afterEach(() => {
      vi.useRealTimers();
   });

   const entries = [
      ["sendDuelInvite", sendDuelInvite, createDuelInvite, inviteParams],
      ["acceptDuel", acceptDuel, acceptDuelInvite, params],
      ["declineDuel", declineDuel, declineDuelInvite, params],
      ["cancelDuel", cancelDuel, cancelDuelInvite, params],
   ] as const;

   describe.each(entries)("%s", (_name, action, repo, args) => {
      it("runs the repository action, then notifies for an allowed result", async () => {
         (repo as unknown as Mock).mockResolvedValue(allowed);

         const result = await (
            action as (a: unknown) => Promise<DuelActionResult>
         )(args);

         expect(result).toBe(allowed);
         expect(repo).toHaveBeenCalledWith(args);
         expect(notifyDuelResult).toHaveBeenCalledWith(allowed);
      });

      it("never notifies for a denied result", async () => {
         (repo as unknown as Mock).mockResolvedValue(denied);

         expect(
            await (action as (a: unknown) => Promise<DuelActionResult>)(args)
         ).toBe(denied);
         expect(notifyDuelResult).not.toHaveBeenCalled();
      });

      it("rethrows a failed transaction and does not notify", async () => {
         (repo as unknown as Mock).mockRejectedValue(new Error("db down"));

         await expect(
            (action as (a: unknown) => Promise<DuelActionResult>)(args)
         ).rejects.toThrow("db down");
         expect(notifyDuelResult).not.toHaveBeenCalled();
      });
   });

   it("notifies only after the transaction has committed", async () => {
      const order: string[] = [];
      vi.mocked(createDuelInvite).mockImplementation(async () => {
         order.push("transaction");
         return allowed;
      });
      vi.mocked(notifyDuelResult).mockImplementation(async () => {
         order.push("notify");
         return { status: "SENT", kind: "INVITE_RECEIVED" };
      });

      await sendDuelInvite(inviteParams);

      expect(order).toEqual(["transaction", "notify"]);
   });

   it("still returns the result if the notifier throws unexpectedly", async () => {
      vi.mocked(createDuelInvite).mockResolvedValue(allowed);
      vi.mocked(notifyDuelResult).mockRejectedValue(new Error("bug"));

      expect(await sendDuelInvite(inviteParams)).toBe(allowed);
   });

   it("stops waiting on a slow Discord call after the timeout", async () => {
      vi.useFakeTimers();
      vi.mocked(createDuelInvite).mockResolvedValue(allowed);
      vi.mocked(notifyDuelResult).mockReturnValue(new Promise(() => {}));

      const pending = sendDuelInvite(inviteParams);
      // The literal, not the constant: the cutoff itself is what is under test.
      await vi.advanceTimersByTimeAsync(3000);

      await expect(pending).resolves.toBe(allowed);
      expect(log.warn).toHaveBeenCalledWith(
         "duels.notification_timed_out",
         expect.any(Object)
      );
   });

   it("cuts a slow Discord call off after exactly 3 seconds, not a moment earlier", async () => {
      vi.useFakeTimers();
      vi.mocked(createDuelInvite).mockResolvedValue(allowed);
      vi.mocked(notifyDuelResult).mockReturnValue(new Promise(() => {}));

      expect(DUEL_NOTIFICATION_TIMEOUT_MS).toBe(3000);
      const pending = sendDuelInvite(inviteParams);
      let settled = false;
      void pending.then(() => {
         settled = true;
      });

      await vi.advanceTimersByTimeAsync(2999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toBe(true);
   });

   it("leaves no timer running and logs nothing once a fast notifier has finished", async () => {
      vi.useFakeTimers();
      vi.mocked(createDuelInvite).mockResolvedValue(allowed);

      await sendDuelInvite(inviteParams);

      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(log.warn).not.toHaveBeenCalled();
   });

   it("does not log a timeout when the notifier finishes in time", async () => {
      vi.mocked(createDuelInvite).mockResolvedValue(allowed);

      await sendDuelInvite(inviteParams);

      expect(log.warn).not.toHaveBeenCalled();
   });
});

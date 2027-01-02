import { beforeEach, describe, expect, it, vi } from "vitest";
import {
   buildAnnouncementMessages,
   parseAnnouncementPayload,
} from "@holdmetoit/discord";
import {
   createPrismaAnnouncementStore,
   dispatchAnnouncement,
   dispatchPendingAnnouncements,
   isPermanentChannelError,
   startAnnouncementDispatcher,
   type AnnouncementStore,
} from "../src/lib/announcement-dispatcher.js";

const payload = {
   version: 1,
   kind: "CHALLENGE_STARTED",
   title: "Winter Grind started",
   description: "Go study!",
};

function createStore(
   rows: Array<{
      id: string;
      channelId: string;
      payload: unknown;
      attempts?: number;
      sentParts?: number;
      messageIds?: string[];
      claimToken?: string;
   }>
) {
   const calls: string[] = [];
   const queue = [...rows];

   const store: AnnouncementStore = {
      async claimNextAnnouncement() {
         const row = queue.shift();
         if (!row) return null;
         return {
            attempts: 0,
            sentParts: 0,
            messageIds: [],
            ...row,
            claimToken: row.claimToken ?? `token:${row.id}`,
         };
      },
      async renewClaim(id, claimToken) {
         calls.push(`renew:${id}:${claimToken}`);
         return true;
      },
      async markPartDelivered(id, claimToken, messageIds, sentParts) {
         calls.push(
            `part:${id}:${claimToken}:${sentParts}:${messageIds.join(",")}`
         );
         return true;
      },
      async markSent(id, claimToken, messageIds) {
         calls.push(`sent:${id}:${claimToken}:${messageIds.join(",")}`);
         return true;
      },
      async markRetry(id, claimToken, error) {
         calls.push(`retry:${id}:${claimToken}:${error}`);
         return true;
      },
      async markFailed(id, claimToken, error) {
         calls.push(`failed:${id}:${claimToken}:${error}`);
         return true;
      },
      async markSkipped(id, claimToken, error) {
         calls.push(`skipped:${id}:${claimToken}:${error}`);
         return true;
      },
   };

   return { store, calls };
}

const longPayload = {
   ...payload,
   description: Array.from(
      { length: 40 },
      (_, index) => `Paragraph ${index + 1}: ${"study hard ".repeat(10)}`
   ).join("\n\n"),
};

function createClient(behaviour: (id: string) => Promise<any>) {
   return {
      channels: {
         fetch: vi.fn(behaviour),
      },
   };
}

describe("dispatchAnnouncement", () => {
   it("sends the rendered message as plain content and marks the row SENT", async () => {
      const { store, calls } = createStore([
         { id: "a1", channelId: "chan_1", payload },
      ]);
      const send = vi.fn(async () => ({ id: "msg_1" }));
      const client = createClient(async () => ({ send }));

      const handled = await dispatchAnnouncement(client, store, {
         maxAttempts: 5,
      });

      expect(handled).toBe(true);
      expect(send).toHaveBeenCalledTimes(1);
      const [message] = send.mock.calls[0] as unknown as [
         { content: string; embeds?: unknown; allowedMentions?: unknown },
      ];
      expect(message.embeds).toBeUndefined();
      expect(message.content).toBe("Winter Grind started\n\nGo study!");
      expect(message.allowedMentions).toEqual({ parse: [] });
      expect(calls).toEqual([
         "part:a1:token:a1:1:msg_1",
         "sent:a1:token:a1:msg_1",
      ]);
   });

   it("allows only the roles mentioned in the message", async () => {
      const { store } = createStore([
         {
            id: "a1",
            channelId: "chan_1",
            payload: {
               ...payload,
               description: "Heads up <@&123456789012345678> and @everyone",
            },
         },
      ]);
      const send = vi.fn(async () => ({ id: "msg_1" }));
      const client = createClient(async () => ({ send }));

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      const [message] = send.mock.calls[0] as unknown as [
         { allowedMentions: unknown },
      ];
      expect(message.allowedMentions).toEqual({
         parse: [],
         roles: ["123456789012345678"],
      });
   });

   it("allows only the users mentioned in the message", async () => {
      const { store } = createStore([
         {
            id: "a1",
            channelId: "chan_1",
            payload: {
               ...payload,
               description:
                  "Reminder <@123456789012345678> and <@!123456789012345678>",
            },
         },
      ]);
      const send = vi.fn(async () => ({ id: "msg_1" }));
      const client = createClient(async () => ({ send }));

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      const [message] = send.mock.calls[0] as unknown as [
         { allowedMentions: unknown },
      ];
      expect(message.allowedMentions).toEqual({
         parse: [],
         users: ["123456789012345678"],
      });
   });

   it("splits long messages and delivers every part in order", async () => {
      const { store, calls } = createStore([
         { id: "a1", channelId: "chan_1", payload: longPayload },
      ]);
      const sentContents: string[] = [];
      const send = vi.fn(async (message: { content: string }) => {
         sentContents.push(message.content);
         return { id: `msg_${sentContents.length}` };
      });
      const client = createClient(async () => ({ send }));

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      expect(sentContents.length).toBeGreaterThan(1);
      for (const chunk of sentContents) {
         expect(chunk.length).toBeLessThanOrEqual(2000);
      }
      expect(sentContents.join("\n\n")).toContain("Paragraph 1:");
      expect(sentContents.join("\n\n")).toContain("Paragraph 40:");
      expect(calls.at(-1)).toMatch(/^sent:a1:token:a1:msg_1,msg_2/);
   });

   it("resumes remaining parts after a partial delivery without resending part one", async () => {
      const parsed = parseAnnouncementPayload(longPayload);
      expect(parsed).not.toBeNull();
      const expectedChunks = buildAnnouncementMessages(parsed!);
      expect(expectedChunks.length).toBeGreaterThan(1);

      const { store, calls } = createStore([
         {
            id: "a1",
            channelId: "chan_1",
            payload: longPayload,
            sentParts: 1,
            messageIds: ["msg_1"],
         },
      ]);
      const sentContents: string[] = [];
      const send = vi.fn(async (message: { content: string }) => {
         sentContents.push(message.content);
         return { id: `msg_${sentContents.length + 1}` };
      });
      const client = createClient(async () => ({ send }));

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      expect(send).toHaveBeenCalledTimes(expectedChunks.length - 1);
      expect(sentContents).toEqual(expectedChunks.slice(1));
      expect(sentContents).not.toContain(expectedChunks[0]);
      expect(calls.filter((call) => call.startsWith("part:"))).toHaveLength(
         expectedChunks.length - 1
      );
      expect(calls.at(-1)).toBe(
         `sent:a1:token:a1:${[
            "msg_1",
            ...Array.from(
               { length: expectedChunks.length - 1 },
               (_, index) => `msg_${index + 2}`
            ),
         ].join(",")}`
      );
   });

   it("returns false when the outbox is empty", async () => {
      const { store } = createStore([]);
      const client = createClient(async () => ({ send: vi.fn() }));

      await expect(
         dispatchAnnouncement(client, store, { maxAttempts: 5 })
      ).resolves.toBe(false);
   });

   it("skips when the channel no longer exists", async () => {
      const { store, calls } = createStore([
         { id: "a1", channelId: "gone", payload },
      ]);
      const client = createClient(async () => null);

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      expect(calls[0]).toMatch(/^skipped:a1:token:a1:/);
   });

   it("dead-letters an invalid payload without sending", async () => {
      const { store, calls } = createStore([
         { id: "a1", channelId: "chan_1", payload: { version: 99 } },
      ]);
      const send = vi.fn();
      const client = createClient(async () => ({ send }));

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      expect(send).not.toHaveBeenCalled();
      expect(calls[0]).toMatch(/^failed:a1:token:a1:/);
   });

   it("retries a transient failure while attempts remain", async () => {
      const { store, calls } = createStore([
         { id: "a1", channelId: "chan_1", payload, attempts: 1 },
      ]);
      const client = createClient(async () => ({
         send: vi.fn(async () => {
            throw new Error("socket hang up");
         }),
      }));

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      expect(calls[0]).toMatch(/^retry:a1:token:a1:/);
   });

   it("dead-letters once attempts are exhausted", async () => {
      const { store, calls } = createStore([
         { id: "a1", channelId: "chan_1", payload, attempts: 5 },
      ]);
      const client = createClient(async () => ({
         send: vi.fn(async () => {
            throw new Error("socket hang up");
         }),
      }));

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      expect(calls[0]).toMatch(/^failed:a1:token:a1:/);
   });

   it("does not retry an unknown-channel Discord error", async () => {
      const { store, calls } = createStore([
         { id: "a1", channelId: "chan_1", payload, attempts: 1 },
      ]);
      const client = createClient(async () => ({
         send: vi.fn(async () => {
            throw new Error("Discord API error (404): Unknown Channel (10003)");
         }),
      }));

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      expect(calls[0]).toMatch(/^failed:a1:token:a1:/);
   });

   it("never leaks the raw error message", async () => {
      const { store, calls } = createStore([
         { id: "a1", channelId: "chan_1", payload, attempts: 1 },
      ]);
      const client = createClient(async () => ({
         send: vi.fn(async () => {
            throw new Error(
               "postgres://user:secret@db.internal:5432/holdmetoit"
            );
         }),
      }));

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      expect(calls[0]).not.toContain("secret");
      expect(calls[0]).toContain(
         "Failed to deliver the announcement to Discord."
      );
   });

   it("stops multipart delivery when a progress write loses ownership", async () => {
      const markPartDelivered = vi.fn(async () => false);
      const markSent = vi.fn(async () => true);
      const store: AnnouncementStore = {
         async claimNextAnnouncement() {
            return {
               id: "a1",
               channelId: "chan_1",
               payload: longPayload,
               attempts: 1,
               sentParts: 0,
               messageIds: [],
               claimToken: "token-1",
            };
         },
         async renewClaim() {
            return true;
         },
         markPartDelivered,
         markSent,
         async markRetry() {
            return true;
         },
         async markFailed() {
            return true;
         },
         async markSkipped() {
            return true;
         },
      };
      let sends = 0;
      const send = vi.fn(async () => {
         sends += 1;
         return { id: `msg_${sends}` };
      });
      const client = createClient(async () => ({ send }));

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      expect(send).toHaveBeenCalledTimes(1);
      expect(markPartDelivered).toHaveBeenCalledTimes(1);
      expect(markSent).not.toHaveBeenCalled();
   });

   it("renews the lease while a delivery is in flight", async () => {
      vi.useFakeTimers();
      try {
         let releaseSend!: (message: { id: string }) => void;
         const pendingSend = new Promise<{ id: string }>((resolve) => {
            releaseSend = resolve;
         });
         const renewClaim = vi.fn(async () => true);
         const markPartDelivered = vi.fn(async () => true);
         const markSent = vi.fn(async () => true);
         const store: AnnouncementStore = {
            async claimNextAnnouncement() {
               return {
                  id: "a1",
                  channelId: "chan_1",
                  payload,
                  attempts: 1,
                  sentParts: 0,
                  messageIds: [],
                  claimToken: "token-1",
               };
            },
            renewClaim,
            markPartDelivered,
            markSent,
            async markRetry() {
               return true;
            },
            async markFailed() {
               return true;
            },
            async markSkipped() {
               return true;
            },
         };
         const send = vi.fn(async () => pendingSend);
         const client = createClient(async () => ({ send }));

         const dispatchPromise = dispatchAnnouncement(client, store, {
            maxAttempts: 5,
            leaseRenewMs: 1_000,
         });
         await vi.advanceTimersByTimeAsync(1_000);
         expect(renewClaim).toHaveBeenCalledWith("a1", "token-1");

         releaseSend({ id: "msg_1" });
         await expect(dispatchPromise).resolves.toBe(true);
         expect(markPartDelivered).toHaveBeenCalledWith(
            "a1",
            "token-1",
            ["msg_1"],
            1
         );
         expect(markSent).toHaveBeenCalledWith("a1", "token-1", ["msg_1"]);
      } finally {
         vi.useRealTimers();
      }
   });

   it("stops without writing when lease renewal loses ownership", async () => {
      vi.useFakeTimers();
      try {
         let releaseSend!: (message: { id: string }) => void;
         const pendingSend = new Promise<{ id: string }>((resolve) => {
            releaseSend = resolve;
         });
         const markPartDelivered = vi.fn(async () => true);
         const markSent = vi.fn(async () => true);
         const markFailed = vi.fn(async () => true);
         const markRetry = vi.fn(async () => true);
         const store: AnnouncementStore = {
            async claimNextAnnouncement() {
               return {
                  id: "a1",
                  channelId: "chan_1",
                  payload: longPayload,
                  attempts: 1,
                  sentParts: 0,
                  messageIds: [],
                  claimToken: "token-1",
               };
            },
            async renewClaim() {
               return false;
            },
            markPartDelivered,
            markSent,
            markRetry,
            markFailed,
            async markSkipped() {
               return true;
            },
         };
         const send = vi.fn(async () => pendingSend);
         const client = createClient(async () => ({ send }));

         const dispatchPromise = dispatchAnnouncement(client, store, {
            maxAttempts: 5,
            leaseRenewMs: 1_000,
         });
         await vi.advanceTimersByTimeAsync(1_000);
         releaseSend({ id: "msg_1" });
         await expect(dispatchPromise).resolves.toBe(true);

         expect(send).toHaveBeenCalledTimes(1);
         expect(markPartDelivered).not.toHaveBeenCalled();
         expect(markSent).not.toHaveBeenCalled();
         expect(markFailed).not.toHaveBeenCalled();
         expect(markRetry).not.toHaveBeenCalled();
      } finally {
         vi.useRealTimers();
      }
   });
});

describe("dispatchPendingAnnouncements", () => {
   it("processes rows until the batch or the queue is exhausted", async () => {
      const { store } = createStore([
         { id: "a1", channelId: "c", payload },
         { id: "a2", channelId: "c", payload },
         { id: "a3", channelId: "c", payload },
      ]);
      const client = createClient(async () => ({
         send: vi.fn(async () => ({ id: "m" })),
      }));

      const handled = await dispatchPendingAnnouncements(client, store, {
         maxAttempts: 5,
         batchSize: 2,
      });

      expect(handled).toBe(2);
   });

   it("defers transient retries until a later poll instead of exhausting the batch", async () => {
      vi.useFakeTimers();
      try {
         vi.setSystemTime(new Date("2027-01-02T00:00:00.000Z"));

         type FakeRow = {
            id: string;
            channelId: string;
            payload: unknown;
            attempts: number;
            sentParts: number;
            messageIds: string[];
            claimToken: string | null;
            claimedAt: number | null;
            nextAttemptAt: number | null;
            status: "PENDING" | "SENT";
            lastError: string | null;
         };
         const rows = new Map<string, FakeRow>([
            [
               "a1",
               {
                  id: "a1",
                  channelId: "fail",
                  payload,
                  attempts: 0,
                  sentParts: 0,
                  messageIds: [],
                  claimToken: null,
                  claimedAt: null,
                  nextAttemptAt: null,
                  status: "PENDING",
                  lastError: null,
               },
            ],
            [
               "a2",
               {
                  id: "a2",
                  channelId: "ok",
                  payload,
                  attempts: 0,
                  sentParts: 0,
                  messageIds: [],
                  claimToken: null,
                  claimedAt: null,
                  nextAttemptAt: null,
                  status: "PENDING",
                  lastError: null,
               },
            ],
         ]);
         const claims: string[] = [];

         const store: AnnouncementStore = {
            async claimNextAnnouncement() {
               const now = Date.now();
               for (const row of rows.values()) {
                  if (
                     row.status !== "PENDING" ||
                     row.claimedAt !== null ||
                     (row.nextAttemptAt !== null && row.nextAttemptAt > now)
                  ) {
                     continue;
                  }
                  row.claimedAt = now;
                  row.attempts += 1;
                  row.claimToken = `token-${row.attempts}`;
                  claims.push(row.id);
                  return {
                     id: row.id,
                     channelId: row.channelId,
                     payload: row.payload,
                     attempts: row.attempts,
                     sentParts: row.sentParts,
                     messageIds: [...row.messageIds],
                     claimToken: row.claimToken,
                  };
               }
               return null;
            },
            async renewClaim() {
               return true;
            },
            async markPartDelivered(id, claimToken, messageIds, sentParts) {
               const row = rows.get(id);
               if (!row || row.claimToken !== claimToken) return false;
               row.messageIds = messageIds;
               row.sentParts = sentParts;
               return true;
            },
            async markSent(id, claimToken, messageIds) {
               const row = rows.get(id);
               if (!row || row.claimToken !== claimToken) return false;
               row.status = "SENT";
               row.messageIds = messageIds;
               row.claimToken = null;
               row.claimedAt = null;
               return true;
            },
            async markRetry(id, claimToken, error) {
               const row = rows.get(id);
               if (!row || row.claimToken !== claimToken) return false;
               row.status = "PENDING";
               row.lastError = error;
               row.claimToken = null;
               row.claimedAt = null;
               row.nextAttemptAt = Date.now() + 30_000;
               return true;
            },
            async markFailed(id, claimToken, error) {
               const row = rows.get(id);
               if (!row || row.claimToken !== claimToken) return false;
               row.status = "SENT";
               row.lastError = error;
               row.claimToken = null;
               row.claimedAt = null;
               return true;
            },
            async markSkipped() {
               return true;
            },
         };
         const client = createClient(async (channelId) => ({
            send: vi.fn(async () => {
               if (channelId === "fail") {
                  throw new Error("socket hang up");
               }
               return { id: `msg-${channelId}` };
            }),
         }));

         const handled = await dispatchPendingAnnouncements(client, store, {
            maxAttempts: 5,
            batchSize: 10,
         });

         expect(handled).toBe(2);
         expect(claims).toEqual(["a1", "a2"]);
         expect(rows.get("a1")?.attempts).toBe(1);
         expect(rows.get("a1")?.status).toBe("PENDING");
         expect(rows.get("a1")?.nextAttemptAt).toBe(Date.now() + 30_000);
         expect(rows.get("a2")?.status).toBe("SENT");

         await vi.advanceTimersByTimeAsync(30_000);
         const handledLater = await dispatchPendingAnnouncements(
            client,
            store,
            { maxAttempts: 5, batchSize: 10 }
         );

         expect(handledLater).toBe(1);
         expect(claims).toEqual(["a1", "a2", "a1"]);
         expect(rows.get("a1")?.attempts).toBe(2);
      } finally {
         vi.useRealTimers();
      }
   });
});

describe("isPermanentChannelError", () => {
   it("matches unknown channel codes only", () => {
      expect(
         isPermanentChannelError(new Error("Unknown Channel (10003)"))
      ).toBe(true);
      expect(isPermanentChannelError(new Error("Missing Access (50001)"))).toBe(
         true
      );
      expect(isPermanentChannelError(new Error("socket hang up"))).toBe(false);
   });
});

describe("startAnnouncementDispatcher", () => {
   it("drains active delivery on stop, avoids overlapping ticks, and never claims after stop", async () => {
      vi.useFakeTimers();
      try {
         let claimCalls = 0;
         let releaseSend!: (message: { id: string }) => void;
         const pendingSend = new Promise<{ id: string }>((resolve) => {
            releaseSend = resolve;
         });
         const calls: string[] = [];
         const store: AnnouncementStore = {
            async claimNextAnnouncement() {
               claimCalls += 1;
               return {
                  id: `a${claimCalls}`,
                  channelId: "c",
                  payload,
                  attempts: 1,
                  sentParts: 0,
                  messageIds: [],
                  claimToken: `token-${claimCalls}`,
               };
            },
            async renewClaim() {
               return true;
            },
            async markPartDelivered(id, claimToken, _messageIds, sentParts) {
               calls.push(`part:${id}:${claimToken}:${sentParts}`);
               return true;
            },
            async markSent(id, claimToken, messageIds) {
               calls.push(`sent:${id}:${claimToken}:${messageIds.join(",")}`);
               return true;
            },
            async markRetry() {
               return true;
            },
            async markFailed() {
               return true;
            },
            async markSkipped() {
               return true;
            },
         };
         const send = vi.fn(async () => pendingSend);
         const fetch = vi.fn(async () => ({ send }));
         const client = { channels: { fetch } };
         const log = { warn: vi.fn(), error: vi.fn() };

         const handle = startAnnouncementDispatcher(client, store, {
            pollSeconds: 30,
            maxAttempts: 5,
            log,
         });

         await vi.advanceTimersByTimeAsync(30_000);
         expect(claimCalls).toBe(1);
         expect(fetch).toHaveBeenCalledTimes(1);
         expect(send).toHaveBeenCalledTimes(1);

         await vi.advanceTimersByTimeAsync(30_000);
         expect(claimCalls).toBe(1);
         expect(send).toHaveBeenCalledTimes(1);

         const stopping = handle.stop();
         let stopResolved = false;
         void stopping.then(() => {
            stopResolved = true;
         });
         await Promise.resolve();
         expect(stopResolved).toBe(false);
         expect(claimCalls).toBe(1);

         releaseSend({ id: "m1" });
         await stopping;

         expect(stopResolved).toBe(true);
         expect(calls.at(-1)).toBe("sent:a1:token-1:m1");

         await vi.advanceTimersByTimeAsync(60_000);
         expect(claimCalls).toBe(1);
         expect(fetch).toHaveBeenCalledTimes(1);
      } finally {
         vi.useRealTimers();
      }
   });
});

describe("createPrismaAnnouncementStore", () => {
   let prisma: any;

   const claimedRow = (overrides: Record<string, unknown> = {}) => ({
      id: "a1",
      channelId: "c",
      payload,
      attempts: 1,
      sentParts: 0,
      messageIds: null,
      claimToken: "token-1",
      ...overrides,
   });

   beforeEach(() => {
      prisma = {
         announcementOutbox: {
            findFirst: vi.fn(),
            findUnique: vi.fn(),
            updateMany: vi.fn(),
         },
         yptCronSettings: {
            findUnique: vi.fn().mockResolvedValue({
               announcementsEnabled: true,
            }),
         },
         announcementSchedule: {
            findUnique: vi.fn().mockResolvedValue({ enabled: true }),
         },
      };
   });

   it("claims a row only when the lease update wins the race", async () => {
      prisma.announcementOutbox.updateMany
         .mockResolvedValueOnce({ count: 0 }) // stale reclaim
         .mockResolvedValueOnce({ count: 0 }); // lost claim
      prisma.announcementOutbox.findFirst.mockResolvedValue({
         id: "a1",
         channelId: "c",
         payload,
         attempts: 0,
      });

      const store = createPrismaAnnouncementStore(prisma);
      await expect(store.claimNextAnnouncement()).resolves.toBeNull();
      expect(prisma.announcementOutbox.findUnique).not.toHaveBeenCalled();
   });

   it("returns fresh progress from the post-claim row", async () => {
      prisma.announcementOutbox.updateMany
         .mockResolvedValueOnce({ count: 0 })
         .mockResolvedValueOnce({ count: 1 });
      prisma.announcementOutbox.findFirst.mockResolvedValue({
         id: "a1",
         channelId: "c",
         payload,
         attempts: 2,
         sentParts: 0,
         messageIds: [],
      });
      prisma.announcementOutbox.findUnique.mockResolvedValue(
         claimedRow({
            attempts: 3,
            sentParts: 1,
            messageIds: ["m1"],
            claimToken: "fresh-token",
         })
      );

      const store = createPrismaAnnouncementStore(prisma);
      const claimed = await store.claimNextAnnouncement();

      expect(claimed).toMatchObject({
         id: "a1",
         attempts: 3,
         sentParts: 1,
         messageIds: ["m1"],
         claimToken: "fresh-token",
      });
      expect(prisma.announcementOutbox.findUnique).toHaveBeenCalledWith({
         where: { id: "a1" },
         select: {
            id: true,
            channelId: true,
            payload: true,
            attempts: true,
            sentParts: true,
            messageIds: true,
            claimToken: true,
         },
      });
   });

   it("increments attempts, stamps claimedAt, and stores a claim token", async () => {
      prisma.announcementOutbox.updateMany
         .mockResolvedValueOnce({ count: 0 })
         .mockResolvedValueOnce({ count: 1 });
      prisma.announcementOutbox.findFirst.mockResolvedValue({
         id: "a1",
         channelId: "c",
         payload,
         attempts: 2,
      });
      prisma.announcementOutbox.findUnique.mockResolvedValue(
         claimedRow({ attempts: 3 })
      );

      const store = createPrismaAnnouncementStore(prisma);
      await store.claimNextAnnouncement();

      const reclaimArgs = prisma.announcementOutbox.updateMany.mock.calls[0][0];
      expect(reclaimArgs.data).toEqual({
         claimedAt: null,
         claimToken: null,
      });

      const claimArgs = prisma.announcementOutbox.updateMany.mock.calls[1][0];
      const expectedWhere = {
         AND: [
            {
               OR: [
                  { acceptReadyAt: null },
                  { acceptReadyAt: { lte: expect.any(Date) } },
               ],
            },
            {
               OR: [
                  { nextAttemptAt: null },
                  { nextAttemptAt: { lte: expect.any(Date) } },
               ],
            },
         ],
      };
      expect(claimArgs.where).toEqual({
         id: "a1",
         status: "PENDING",
         claimedAt: null,
         ...expectedWhere,
      });
      expect(prisma.announcementOutbox.findFirst).toHaveBeenCalledWith({
         where: {
            status: "PENDING",
            claimedAt: null,
            ...expectedWhere,
         },
         orderBy: { createdAt: "asc" },
      });
      expect(claimArgs.data.attempts).toEqual({ increment: 1 });
      expect(claimArgs.data.claimedAt).toBeInstanceOf(Date);
      expect(claimArgs.data.claimToken).toEqual(expect.any(String));
      expect(claimArgs.data.claimToken.length).toBeGreaterThan(10);
   });

   it("queries ungated rows and rows whose acceptReadyAt and nextAttemptAt are due", async () => {
      prisma.announcementOutbox.updateMany.mockResolvedValue({ count: 0 });
      prisma.announcementOutbox.findFirst.mockResolvedValue(null);

      const store = createPrismaAnnouncementStore(prisma);
      await expect(store.claimNextAnnouncement()).resolves.toBeNull();
      expect(prisma.announcementOutbox.findFirst).toHaveBeenCalledWith(
         expect.objectContaining({
            where: expect.objectContaining({
               AND: [
                  {
                     OR: [
                        { acceptReadyAt: null },
                        { acceptReadyAt: { lte: expect.any(Date) } },
                     ],
                  },
                  {
                     OR: [
                        { nextAttemptAt: null },
                        { nextAttemptAt: { lte: expect.any(Date) } },
                     ],
                  },
               ],
            }),
         })
      );
   });

   it("claims an announcement once its countdown has elapsed", async () => {
      vi.useFakeTimers();
      try {
         const now = new Date("2027-01-01T00:01:00.000Z");
         vi.setSystemTime(now);
         prisma.announcementOutbox.updateMany
            .mockResolvedValueOnce({ count: 0 })
            .mockResolvedValueOnce({ count: 1 });
         prisma.announcementOutbox.findFirst.mockResolvedValue({
            id: "a1",
            channelId: "c",
            payload,
            attempts: 0,
            acceptReadyAt: new Date(now.getTime() - 1_000),
         });
         prisma.announcementOutbox.findUnique.mockResolvedValue(
            claimedRow({ attempts: 1 })
         );

         const store = createPrismaAnnouncementStore(prisma);
         await expect(store.claimNextAnnouncement()).resolves.toMatchObject({
            id: "a1",
            attempts: 1,
         });
         expect(prisma.announcementOutbox.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
               where: expect.objectContaining({
                  AND: [
                     {
                        OR: [
                           { acceptReadyAt: null },
                           { acceptReadyAt: { lte: now } },
                        ],
                     },
                     {
                        OR: [
                           { nextAttemptAt: null },
                           { nextAttemptAt: { lte: now } },
                        ],
                     },
                  ],
               }),
            })
         );
      } finally {
         vi.useRealTimers();
      }
   });

   it("pauses claims while global announcements are disabled", async () => {
      prisma.yptCronSettings.findUnique.mockResolvedValue({
         announcementsEnabled: false,
      });

      const store = createPrismaAnnouncementStore(prisma);
      await expect(store.claimNextAnnouncement()).resolves.toBeNull();

      expect(prisma.announcementOutbox.findFirst).not.toHaveBeenCalled();
      expect(prisma.announcementOutbox.updateMany).not.toHaveBeenCalled();
   });

   it("pauses claims while the announcement schedule is disabled", async () => {
      prisma.announcementSchedule.findUnique.mockResolvedValue({
         enabled: false,
      });

      const store = createPrismaAnnouncementStore(prisma);
      await expect(store.claimNextAnnouncement()).resolves.toBeNull();

      expect(prisma.announcementOutbox.findFirst).not.toHaveBeenCalled();
      expect(prisma.announcementOutbox.updateMany).not.toHaveBeenCalled();
   });

   it("resumes claiming queued rows when the master switch is re-enabled", async () => {
      prisma.yptCronSettings.findUnique
         .mockResolvedValueOnce({ announcementsEnabled: false })
         .mockResolvedValue({ announcementsEnabled: true });
      prisma.announcementOutbox.updateMany
         .mockResolvedValueOnce({ count: 0 })
         .mockResolvedValueOnce({ count: 1 });
      prisma.announcementOutbox.findFirst.mockResolvedValue({
         id: "a1",
         channelId: "c",
         payload,
         attempts: 0,
      });
      prisma.announcementOutbox.findUnique.mockResolvedValue(
         claimedRow({ attempts: 1 })
      );

      const store = createPrismaAnnouncementStore(prisma);

      await expect(store.claimNextAnnouncement()).resolves.toBeNull();
      await expect(store.claimNextAnnouncement()).resolves.toMatchObject({
         id: "a1",
         attempts: 1,
      });
      expect(prisma.announcementOutbox.findFirst).toHaveBeenCalledTimes(1);
   });

   it("defers transient retries using the configured retry delay", async () => {
      vi.useFakeTimers();
      try {
         const now = new Date("2027-01-02T00:00:00.000Z");
         vi.setSystemTime(now);
         prisma.announcementOutbox.updateMany.mockResolvedValue({ count: 1 });

         const store = createPrismaAnnouncementStore(prisma, {
            retryDelayMs: 45_000,
         });
         await expect(
            store.markRetry("a1", "token-1", "retry me")
         ).resolves.toBe(true);

         const retryArgs =
            prisma.announcementOutbox.updateMany.mock.calls[0][0];
         expect(retryArgs).toEqual({
            where: { id: "a1", claimToken: "token-1", status: "PENDING" },
            data: {
               status: "PENDING",
               claimedAt: null,
               claimToken: null,
               nextAttemptAt: new Date(now.getTime() + 45_000),
               lastError: "retry me",
            },
         });

         prisma.announcementOutbox.updateMany.mockReset();
         prisma.announcementOutbox.updateMany.mockResolvedValue({ count: 0 });
         prisma.announcementOutbox.findFirst.mockResolvedValue(null);

         await expect(store.claimNextAnnouncement()).resolves.toBeNull();
         const findArgs = prisma.announcementOutbox.findFirst.mock.calls[0][0];
         expect(findArgs.where.AND[1]).toEqual({
            OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
         });
      } finally {
         vi.useRealTimers();
      }
   });

   it("writes fenced statuses with the claim token and sanitized error", async () => {
      prisma.announcementOutbox.updateMany.mockResolvedValue({ count: 1 });
      const store = createPrismaAnnouncementStore(prisma);

      await expect(store.markFailed("a1", "tok1", "boom")).resolves.toBe(true);
      await expect(store.markSkipped("a2", "tok2", "gone")).resolves.toBe(true);
      await expect(store.markRetry("a3", "tok3", "retry me")).resolves.toBe(
         true
      );
      await expect(
         store.markPartDelivered("a5", "tok5", ["m1"], 1)
      ).resolves.toBe(true);
      await expect(store.markSent("a4", "tok4", ["m1"])).resolves.toBe(true);

      const calls = prisma.announcementOutbox.updateMany.mock.calls;
      for (const [index, token, id] of [
         [0, "tok1", "a1"],
         [1, "tok2", "a2"],
         [2, "tok3", "a3"],
         [3, "tok5", "a5"],
         [4, "tok4", "a4"],
      ] as const) {
         expect(calls[index][0].where).toEqual({
            id,
            claimToken: token,
            status: "PENDING",
         });
      }

      expect(calls[0][0].data).toMatchObject({
         status: "FAILED",
         lastError: "boom",
         claimedAt: null,
         claimToken: null,
         nextAttemptAt: null,
      });
      expect(calls[1][0].data).toMatchObject({
         status: "SKIPPED",
         lastError: "gone",
         claimedAt: null,
         claimToken: null,
         nextAttemptAt: null,
      });
      expect(calls[2][0].data).toMatchObject({
         status: "PENDING",
         claimedAt: null,
         claimToken: null,
         lastError: "retry me",
         nextAttemptAt: expect.any(Date),
      });
      expect(calls[3][0].data).toMatchObject({
         messageIds: ["m1"],
         sentParts: 1,
      });
      expect(calls[4][0].data).toMatchObject({
         status: "SENT",
         claimedAt: null,
         claimToken: null,
         nextAttemptAt: null,
         messageId: "m1",
         messageIds: ["m1"],
      });
   });

   it("renews the claim lease and fences stale workers out", async () => {
      prisma.announcementOutbox.updateMany.mockResolvedValue({ count: 1 });
      const store = createPrismaAnnouncementStore(prisma);

      await expect(store.renewClaim("a1", "token-1")).resolves.toBe(true);
      expect(prisma.announcementOutbox.updateMany).toHaveBeenCalledWith({
         where: { id: "a1", claimToken: "token-1", status: "PENDING" },
         data: { claimedAt: expect.any(Date) },
      });

      prisma.announcementOutbox.updateMany.mockResolvedValue({ count: 0 });
      await expect(store.renewClaim("a1", "stale")).resolves.toBe(false);
      await expect(
         store.markPartDelivered("a1", "stale", ["m1"], 1)
      ).resolves.toBe(false);
      await expect(store.markSent("a1", "stale", ["m1"])).resolves.toBe(false);
      await expect(store.markRetry("a1", "stale", "err")).resolves.toBe(false);
      await expect(store.markFailed("a1", "stale", "err")).resolves.toBe(false);
      await expect(store.markSkipped("a1", "stale", "err")).resolves.toBe(
         false
      );
   });
});

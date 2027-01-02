import { beforeEach, describe, expect, it, vi } from "vitest";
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
   }>
) {
   const calls: string[] = [];
   const queue = [...rows];

   const store: AnnouncementStore = {
      async claimNextAnnouncement() {
         const row = queue.shift();
         if (!row) return null;
         return { attempts: 0, ...row };
      },
      async markPartDelivered(id, messageIds, sentParts) {
         calls.push(`part:${id}:${sentParts}:${messageIds.join(",")}`);
      },
      async markSent(id, messageIds) {
         calls.push(`sent:${id}:${messageIds.join(",")}`);
      },
      async markRetry(id, error) {
         calls.push(`retry:${id}:${error}`);
      },
      async markFailed(id, error) {
         calls.push(`failed:${id}:${error}`);
      },
      async markSkipped(id, error) {
         calls.push(`skipped:${id}:${error}`);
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
      expect(calls).toEqual(["part:a1:1:msg_1", "sent:a1:msg_1"]);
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
      expect(calls.at(-1)).toMatch(/^sent:a1:msg_1,msg_2/);
   });

   it("resumes remaining parts after a partial delivery", async () => {
      const { store, calls } = createStore([
         {
            id: "a1",
            channelId: "chan_1",
            payload: longPayload,
            sentParts: 1,
            messageIds: ["msg_1"],
         },
      ]);
      const send = vi.fn(async () => ({ id: "msg_2" }));
      const client = createClient(async () => ({ send }));

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      expect(calls.filter((call) => call.startsWith("sent:"))).toHaveLength(1);
      expect(calls.at(-1)).toMatch(/^sent:a1:msg_1/);
      expect(send).toHaveBeenCalled();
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

      expect(calls[0]).toMatch(/^skipped:a1:/);
   });

   it("dead-letters an invalid payload without sending", async () => {
      const { store, calls } = createStore([
         { id: "a1", channelId: "chan_1", payload: { version: 99 } },
      ]);
      const send = vi.fn();
      const client = createClient(async () => ({ send }));

      await dispatchAnnouncement(client, store, { maxAttempts: 5 });

      expect(send).not.toHaveBeenCalled();
      expect(calls[0]).toMatch(/^failed:a1:/);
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

      expect(calls[0]).toMatch(/^retry:a1:/);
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

      expect(calls[0]).toMatch(/^failed:a1:/);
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

      expect(calls[0]).toMatch(/^failed:a1:/);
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
   it("stops cleanly and never overlaps ticks", async () => {
      vi.useFakeTimers();
      try {
         const { store } = createStore([]);
         const client = createClient(async () => ({ send: vi.fn() }));
         const log = { warn: vi.fn(), error: vi.fn() };

         const handle = startAnnouncementDispatcher(client, store, {
            pollSeconds: 30,
            maxAttempts: 5,
            log,
         });

         await vi.advanceTimersByTimeAsync(30_000);
         handle.stop();
         await vi.advanceTimersByTimeAsync(30_000);

         expect(client.channels.fetch).not.toHaveBeenCalled();
      } finally {
         vi.useRealTimers();
      }
   });
});

describe("createPrismaAnnouncementStore", () => {
   let prisma: any;

   beforeEach(() => {
      prisma = {
         announcementOutbox: {
            findFirst: vi.fn(),
            updateMany: vi.fn(),
            update: vi.fn(),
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

      prisma.announcementOutbox.updateMany
         .mockResolvedValueOnce({ count: 0 })
         .mockResolvedValueOnce({ count: 1 });
      const claimed = await store.claimNextAnnouncement();
      expect(claimed).toMatchObject({ id: "a1", attempts: 1 });
   });

   it("increments attempts and stamps claimedAt on claim", async () => {
      prisma.announcementOutbox.updateMany
         .mockResolvedValueOnce({ count: 0 })
         .mockResolvedValueOnce({ count: 1 });
      prisma.announcementOutbox.findFirst.mockResolvedValue({
         id: "a1",
         channelId: "c",
         payload,
         attempts: 2,
      });

      const store = createPrismaAnnouncementStore(prisma);
      await store.claimNextAnnouncement();

      const claimArgs = prisma.announcementOutbox.updateMany.mock.calls[1][0];
      expect(claimArgs.where).toEqual({
         id: "a1",
         status: "PENDING",
         claimedAt: null,
         OR: [
            { acceptReadyAt: null },
            { acceptReadyAt: { lte: expect.any(Date) } },
         ],
      });
      expect(prisma.announcementOutbox.findFirst).toHaveBeenCalledWith({
         where: {
            status: "PENDING",
            claimedAt: null,
            OR: [
               { acceptReadyAt: null },
               { acceptReadyAt: { lte: expect.any(Date) } },
            ],
         },
         orderBy: { createdAt: "asc" },
      });
      expect(claimArgs.data.attempts).toEqual({ increment: 1 });
      expect(claimArgs.data.claimedAt).toBeInstanceOf(Date);
   });

   it("queries ungated rows and rows whose acceptReadyAt is due", async () => {
      prisma.announcementOutbox.updateMany.mockResolvedValue({ count: 0 });
      prisma.announcementOutbox.findFirst.mockResolvedValue(null);

      const store = createPrismaAnnouncementStore(prisma);
      await expect(store.claimNextAnnouncement()).resolves.toBeNull();
      expect(prisma.announcementOutbox.findFirst).toHaveBeenCalledWith(
         expect.objectContaining({
            where: expect.objectContaining({
               OR: [
                  { acceptReadyAt: null },
                  { acceptReadyAt: { lte: expect.any(Date) } },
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

         const store = createPrismaAnnouncementStore(prisma);
         await expect(store.claimNextAnnouncement()).resolves.toMatchObject({
            id: "a1",
            attempts: 1,
         });
         expect(prisma.announcementOutbox.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
               where: expect.objectContaining({
                  OR: [
                     { acceptReadyAt: null },
                     { acceptReadyAt: { lte: now } },
                  ],
               }),
            })
         );
      } finally {
         vi.useRealTimers();
      }
   });

   it("writes terminal statuses with the sanitized error", async () => {
      prisma.announcementOutbox.update.mockResolvedValue({});
      const store = createPrismaAnnouncementStore(prisma);

      await store.markFailed("a1", "boom");
      await store.markSkipped("a2", "gone");
      await store.markRetry("a3", "retry me");
      await store.markPartDelivered("a5", ["m1"], 1);
      await store.markSent("a4", ["m1"]);

      expect(
         prisma.announcementOutbox.update.mock.calls[0][0].data
      ).toMatchObject({
         status: "FAILED",
         lastError: "boom",
      });
      expect(
         prisma.announcementOutbox.update.mock.calls[1][0].data
      ).toMatchObject({
         status: "SKIPPED",
      });
      expect(
         prisma.announcementOutbox.update.mock.calls[2][0].data
      ).toMatchObject({
         status: "PENDING",
         claimedAt: null,
      });
      expect(
         prisma.announcementOutbox.update.mock.calls[3][0].data
      ).toMatchObject({
         messageIds: ["m1"],
         sentParts: 1,
      });
      expect(
         prisma.announcementOutbox.update.mock.calls[4][0].data
      ).toMatchObject({
         status: "SENT",
         messageId: "m1",
         messageIds: ["m1"],
      });
   });
});

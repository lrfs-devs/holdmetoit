import {
   buildAnnouncementAllowedMentions,
   buildAnnouncementMessages,
   parseAnnouncementPayload,
   type AnnouncementAllowedMentions,
} from "@holdmetoit/discord";
import { sanitizeTaskerError } from "./error-sanitizer.js";

export interface ClaimableAnnouncement {
   id: string;
   channelId: string;
   payload: unknown;
   attempts: number;
   /** Number of split message parts already delivered before this claim. */
   sentParts?: number;
   /** Discord message ids already recorded for delivered parts. */
   messageIds?: string[];
}

export interface AnnouncementStore {
   claimNextAnnouncement(): Promise<ClaimableAnnouncement | null>;
   markPartDelivered(
      id: string,
      messageIds: string[],
      sentParts: number
   ): Promise<unknown>;
   markSent(id: string, messageIds: string[]): Promise<unknown>;
   markRetry(id: string, error: string): Promise<unknown>;
   markFailed(id: string, error: string): Promise<unknown>;
   markSkipped(id: string, error: string): Promise<unknown>;
}

export interface AnnouncementChannel {
   send(message: {
      content: string;
      allowedMentions?: AnnouncementAllowedMentions;
   }): Promise<{ id: string }>;
}

export interface AnnouncementClient {
   channels: {
      fetch(id: string): Promise<AnnouncementChannel | null>;
   };
}

export interface DispatchOptions {
   maxAttempts: number;
}

const UNKNOWN_CHANNEL_CODES = ["10003", "50001"];

/**
 * True when an error means the target channel is gone or unreachable for the bot,
 * in which case retrying can never succeed.
 */
export function isPermanentChannelError(error: unknown): boolean {
   const message = error instanceof Error ? error.message : String(error);
   return UNKNOWN_CHANNEL_CODES.some((code) => message.includes(code));
}

/**
 * Claims, renders and delivers one outbox row.
 * Returns true when the row was handled (sent, skipped or dead-lettered).
 */
export async function dispatchAnnouncement(
   client: AnnouncementClient,
   store: AnnouncementStore,
   options: DispatchOptions
): Promise<boolean> {
   const row = await store.claimNextAnnouncement();
   if (!row) return false;

   const payload = parseAnnouncementPayload(row.payload);
   if (!payload) {
      await store.markFailed(row.id, "Invalid announcement payload.");
      return true;
   }

   try {
      const channel = await client.channels.fetch(row.channelId);
      if (!channel) {
         await store.markSkipped(row.id, "Announcement channel not found.");
         return true;
      }

      const messages = buildAnnouncementMessages(payload);
      if (messages.length === 0) {
         await store.markFailed(row.id, "Empty announcement payload.");
         return true;
      }

      const alreadySent = Math.max(
         0,
         Math.min(row.sentParts ?? 0, messages.length)
      );
      const messageIds = [...(row.messageIds ?? [])];

      for (let index = alreadySent; index < messages.length; index += 1) {
         const content = messages[index]!;
         const message = await channel.send({
            content,
            allowedMentions: buildAnnouncementAllowedMentions(content),
         });
         if (message?.id) messageIds.push(message.id);
         await store.markPartDelivered(row.id, messageIds, index + 1);
      }

      await store.markSent(row.id, messageIds);
      return true;
   } catch (error) {
      const safeError = sanitizeTaskerError(
         error,
         "Failed to deliver the announcement to Discord."
      );

      if (
         isPermanentChannelError(error) ||
         row.attempts >= options.maxAttempts
      ) {
         await store.markFailed(row.id, safeError);
      } else {
         await store.markRetry(row.id, safeError);
      }
      return true;
   }
}

/**
 * Processes up to `batchSize` rows in order.
 */
export async function dispatchPendingAnnouncements(
   client: AnnouncementClient,
   store: AnnouncementStore,
   options: DispatchOptions & { batchSize?: number }
): Promise<number> {
   const batchSize = options.batchSize ?? 10;
   let handled = 0;

   while (handled < batchSize) {
      const didWork = await dispatchAnnouncement(client, store, options);
      if (!didWork) break;
      handled += 1;
   }

   return handled;
}

export interface DispatcherOptions extends DispatchOptions {
   pollSeconds: number;
   batchSize?: number;
   log?: {
      warn: (message: string, meta?: unknown) => void;
      error: (message: string, meta?: unknown) => void;
   };
}

export interface DispatcherHandle {
   stop(): void;
}

/**
 * Starts the outbox polling loop. Mirrors the ypt-bot scheduler pattern:
 * a self-rescheduling unref'd timer with an in-flight guard.
 */
export function startAnnouncementDispatcher(
   client: AnnouncementClient,
   store: AnnouncementStore,
   options: DispatcherOptions
): DispatcherHandle {
   const log = options.log ?? console;
   const intervalMs = Math.max(1, options.pollSeconds) * 1000;

   let stopped = false;
   let inFlight = false;
   let timer: ReturnType<typeof setTimeout> | null = null;

   const tick = async () => {
      if (stopped) return;
      if (inFlight) {
         log.warn(
            "Announcement dispatch skipped: previous tick still running."
         );
         return;
      }

      inFlight = true;
      try {
         await dispatchPendingAnnouncements(client, store, options);
      } catch (error) {
         log.error("Announcement dispatch tick failed.", {
            error: sanitizeTaskerError(error),
         });
      } finally {
         inFlight = false;
      }
   };

   const scheduleNext = () => {
      if (stopped) return;
      timer = setTimeout(() => {
         void tick().finally(scheduleNext);
      }, intervalMs);
      if (typeof timer.unref === "function") timer.unref();
   };

   scheduleNext();

   return {
      stop() {
         stopped = true;
         if (timer) clearTimeout(timer);
      },
   };
}

/**
 * Prisma-backed store over the shared AnnouncementOutbox table.
 * `claimNextAnnouncement` is a lease: the updateMany predicate makes two
 * Tasker instances race safely (only one gets count === 1).
 */
export function createPrismaAnnouncementStore(
   prisma: any,
   options: { staleClaimMs?: number } = {}
): AnnouncementStore {
   const staleClaimMs = options.staleClaimMs ?? 5 * 60 * 1000;

   const reclaimStale = async () => {
      const cutoff = new Date(Date.now() - staleClaimMs);
      await prisma.announcementOutbox.updateMany({
         where: {
            status: "PENDING",
            claimedAt: { not: null, lt: cutoff },
         },
         data: { claimedAt: null },
      });
   };

   return {
      async claimNextAnnouncement() {
         await reclaimStale().catch(() => {});

         const now = new Date();
         const dueFilter = {
            OR: [{ acceptReadyAt: null }, { acceptReadyAt: { lte: now } }],
         };

         const candidate = await prisma.announcementOutbox.findFirst({
            where: {
               status: "PENDING",
               claimedAt: null,
               ...dueFilter,
            },
            orderBy: { createdAt: "asc" },
         });
         if (!candidate) return null;

         const claim = await prisma.announcementOutbox.updateMany({
            where: {
               id: candidate.id,
               status: "PENDING",
               claimedAt: null,
               ...dueFilter,
            },
            data: { claimedAt: new Date(), attempts: { increment: 1 } },
         });
         if (claim.count !== 1) return null;

         const messageIds = Array.isArray(candidate.messageIds)
            ? (candidate.messageIds as unknown[]).filter(
                 (value): value is string => typeof value === "string"
              )
            : [];

         return {
            id: candidate.id,
            channelId: candidate.channelId,
            payload: candidate.payload,
            attempts: candidate.attempts + 1,
            sentParts:
               typeof candidate.sentParts === "number"
                  ? candidate.sentParts
                  : 0,
            messageIds,
         };
      },
      markPartDelivered(id, messageIds, sentParts) {
         return prisma.announcementOutbox.update({
            where: { id },
            data: { messageIds, sentParts },
         });
      },
      markSent(id, messageIds) {
         return prisma.announcementOutbox.update({
            where: { id },
            data: {
               status: "SENT",
               sentAt: new Date(),
               messageId: messageIds[0] ?? null,
               messageIds,
               lastError: null,
            },
         });
      },
      markRetry(id, error) {
         return prisma.announcementOutbox.update({
            where: { id },
            data: { status: "PENDING", claimedAt: null, lastError: error },
         });
      },
      markFailed(id, error) {
         return prisma.announcementOutbox.update({
            where: { id },
            data: { status: "FAILED", lastError: error },
         });
      },
      markSkipped(id, error) {
         return prisma.announcementOutbox.update({
            where: { id },
            data: { status: "SKIPPED", lastError: error },
         });
      },
   };
}

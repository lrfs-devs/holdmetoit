import { randomUUID } from "node:crypto";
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
   /** Fencing token generated for this claim. */
   claimToken: string;
}

export interface AnnouncementStore {
   claimNextAnnouncement(): Promise<ClaimableAnnouncement | null>;
   renewClaim(id: string, claimToken: string): Promise<boolean>;
   markPartDelivered(
      id: string,
      claimToken: string,
      messageIds: string[],
      sentParts: number
   ): Promise<boolean>;
   markSent(
      id: string,
      claimToken: string,
      messageIds: string[]
   ): Promise<boolean>;
   markRetry(id: string, claimToken: string, error: string): Promise<boolean>;
   markFailed(id: string, claimToken: string, error: string): Promise<boolean>;
   markSkipped(id: string, claimToken: string, error: string): Promise<boolean>;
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
   /** How often an active delivery renews its claim lease. Defaults to 60s. */
   leaseRenewMs?: number;
}

const DEFAULT_LEASE_RENEW_MS = 60_000;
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

   let ownershipLost = false;
   let renewalInFlight = false;

   const renewLease = async () => {
      if (ownershipLost || renewalInFlight) return;
      renewalInFlight = true;
      try {
         const renewed = await store.renewClaim(row.id, row.claimToken);
         if (!renewed) ownershipLost = true;
      } catch {
         ownershipLost = true;
      } finally {
         renewalInFlight = false;
      }
   };

   const leaseRenewMs = Math.max(
      1,
      options.leaseRenewMs ?? DEFAULT_LEASE_RENEW_MS
   );
   const heartbeat = setInterval(() => {
      void renewLease();
   }, leaseRenewMs);
   if (typeof heartbeat.unref === "function") heartbeat.unref();

   try {
      const payload = parseAnnouncementPayload(row.payload);
      if (!payload) {
         if (!ownershipLost) {
            await store.markFailed(
               row.id,
               row.claimToken,
               "Invalid announcement payload."
            );
         }
         return true;
      }

      const channel = await client.channels.fetch(row.channelId);
      if (ownershipLost) return true;
      if (!channel) {
         await store.markSkipped(
            row.id,
            row.claimToken,
            "Announcement channel not found."
         );
         return true;
      }

      const messages = buildAnnouncementMessages(payload);
      if (messages.length === 0) {
         await store.markFailed(
            row.id,
            row.claimToken,
            "Empty announcement payload."
         );
         return true;
      }

      const alreadySent = Math.max(
         0,
         Math.min(row.sentParts ?? 0, messages.length)
      );
      const messageIds = [...(row.messageIds ?? [])];

      for (let index = alreadySent; index < messages.length; index += 1) {
         if (ownershipLost) return true;

         const content = messages[index]!;
         const message = await channel.send({
            content,
            allowedMentions: buildAnnouncementAllowedMentions(content),
         });
         if (ownershipLost) return true;
         if (message?.id) messageIds.push(message.id);

         const saved = await store.markPartDelivered(
            row.id,
            row.claimToken,
            messageIds,
            index + 1
         );
         if (!saved) return true;
      }

      if (ownershipLost) return true;
      await store.markSent(row.id, row.claimToken, messageIds);
      return true;
   } catch (error) {
      if (ownershipLost) return true;

      const safeError = sanitizeTaskerError(
         error,
         "Failed to deliver the announcement to Discord."
      );

      if (
         isPermanentChannelError(error) ||
         row.attempts >= options.maxAttempts
      ) {
         await store.markFailed(row.id, row.claimToken, safeError);
      } else {
         await store.markRetry(row.id, row.claimToken, safeError);
      }
      return true;
   } finally {
      clearInterval(heartbeat);
   }
}

export interface PendingDispatchOptions extends DispatchOptions {
   batchSize?: number;
   shouldStop?: () => boolean;
}

/**
 * Processes up to `batchSize` rows in order.
 */
export async function dispatchPendingAnnouncements(
   client: AnnouncementClient,
   store: AnnouncementStore,
   options: PendingDispatchOptions
): Promise<number> {
   const batchSize = options.batchSize ?? 10;
   let handled = 0;

   while (handled < batchSize) {
      if (options.shouldStop?.()) break;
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
   stop(): Promise<void>;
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
   let activeTick: Promise<void> | null = null;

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
         await dispatchPendingAnnouncements(client, store, {
            ...options,
            shouldStop: () => stopped,
         });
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
         const current = tick();
         activeTick = current;
         void current.finally(() => {
            if (activeTick === current) activeTick = null;
            scheduleNext();
         });
      }, intervalMs);
      if (typeof timer.unref === "function") timer.unref();
   };

   scheduleNext();

   let stopPromise: Promise<void> | null = null;

   return {
      stop() {
         if (stopPromise) return stopPromise;
         stopped = true;
         if (timer) {
            clearTimeout(timer);
            timer = null;
         }
         stopPromise = (activeTick ?? Promise.resolve()).then(() => undefined);
         return stopPromise;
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
   options: { staleClaimMs?: number; retryDelayMs?: number } = {}
): AnnouncementStore {
   const staleClaimMs = options.staleClaimMs ?? 5 * 60 * 1000;
   const retryDelayMs = options.retryDelayMs ?? 30_000;

   const reclaimStale = async () => {
      const cutoff = new Date(Date.now() - staleClaimMs);
      await prisma.announcementOutbox.updateMany({
         where: {
            status: "PENDING",
            claimedAt: { not: null, lt: cutoff },
         },
         data: { claimedAt: null, claimToken: null },
      });
   };

   const updateClaimed = async (
      id: string,
      claimToken: string,
      data: Record<string, unknown>
   ): Promise<boolean> => {
      const result = await prisma.announcementOutbox.updateMany({
         where: { id, claimToken, status: "PENDING" },
         data,
      });
      return result.count === 1;
   };

   return {
      async claimNextAnnouncement() {
         const [settings, schedule] = await Promise.all([
            prisma.yptCronSettings.findUnique({
               where: { id: "default" },
               select: { announcementsEnabled: true },
            }),
            prisma.announcementSchedule.findUnique({
               where: { id: "default" },
               select: { enabled: true },
            }),
         ]);
         const masterEnabled =
            settings?.announcementsEnabled !== false &&
            schedule?.enabled !== false;
         if (!masterEnabled) return null;

         await reclaimStale().catch(() => {});

         const now = new Date();
         const dueFilter = {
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

         const claimToken = randomUUID();
         const claim = await prisma.announcementOutbox.updateMany({
            where: {
               id: candidate.id,
               status: "PENDING",
               claimedAt: null,
               ...dueFilter,
            },
            data: { claimedAt: now, attempts: { increment: 1 }, claimToken },
         });
         if (claim.count !== 1) return null;

         const claimed = await prisma.announcementOutbox.findUnique({
            where: { id: candidate.id },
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
         if (!claimed?.claimToken) return null;

         const messageIds = Array.isArray(claimed.messageIds)
            ? (claimed.messageIds as unknown[]).filter(
                 (value): value is string => typeof value === "string"
              )
            : [];

         return {
            id: claimed.id,
            channelId: claimed.channelId,
            payload: claimed.payload,
            attempts: claimed.attempts,
            sentParts:
               typeof claimed.sentParts === "number" ? claimed.sentParts : 0,
            messageIds,
            claimToken: claimed.claimToken,
         };
      },
      renewClaim(id, claimToken) {
         return updateClaimed(id, claimToken, { claimedAt: new Date() });
      },
      markPartDelivered(id, claimToken, messageIds, sentParts) {
         return updateClaimed(id, claimToken, { messageIds, sentParts });
      },
      markSent(id, claimToken, messageIds) {
         return updateClaimed(id, claimToken, {
            status: "SENT",
            claimedAt: null,
            claimToken: null,
            nextAttemptAt: null,
            sentAt: new Date(),
            messageId: messageIds[0] ?? null,
            messageIds,
            lastError: null,
         });
      },
      markRetry(id, claimToken, error) {
         return updateClaimed(id, claimToken, {
            status: "PENDING",
            claimedAt: null,
            claimToken: null,
            nextAttemptAt: new Date(Date.now() + retryDelayMs),
            lastError: error,
         });
      },
      markFailed(id, claimToken, error) {
         return updateClaimed(id, claimToken, {
            status: "FAILED",
            claimedAt: null,
            claimToken: null,
            nextAttemptAt: null,
            lastError: error,
         });
      },
      markSkipped(id, claimToken, error) {
         return updateClaimed(id, claimToken, {
            status: "SKIPPED",
            claimedAt: null,
            claimToken: null,
            nextAttemptAt: null,
            lastError: error,
         });
      },
   };
}

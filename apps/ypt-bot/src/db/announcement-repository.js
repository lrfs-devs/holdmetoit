import { prisma } from "./client.js";
import { logger } from "../lib/logger.js";
import {
   ANNOUNCEMENT_PAYLOAD_VERSION,
   buildAnnouncementVars,
   getDefaultAnnouncementTemplate,
   isAnnouncementEnabled,
   isTeamFormationDone,
   normalizeAnnouncementFormat,
   pickAnnouncementTemplate,
   renderAnnouncementTemplate,
} from "@holdmetoit/discord/announcement";
import { loadAnnouncementVars } from "../announcement/vars.js";

export { isTeamFormationDone };

export const ANNOUNCEMENT_KINDS = Object.freeze({
   CHALLENGE_CREATED: "CHALLENGE_CREATED",
   TEAM_FORMATION_DONE: "TEAM_FORMATION_DONE",
   CHALLENGE_STARTED: "CHALLENGE_STARTED",
   CHALLENGE_ENDED: "CHALLENGE_ENDED",
});

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Executes fn, logging instead of throwing when it fails.
 * Announcements must never break ingest or locking.
 */
async function bestEffort(fn, context, log) {
   try {
      return await fn();
   } catch (error) {
      log.warn("announcement_enqueue_failed", {
         ...context,
         error: error?.message || String(error),
      });
      return null;
   }
}

function normalizeOffset(value, fallbackMs) {
   if (value === null || value === undefined || value === "") {
      return fallbackMs;
   }
   const num = Number(value);
   return Number.isFinite(num) ? num * 1000 : fallbackMs;
}

/**
 * Resolves the admin-editable template for a kind: challenge+format override,
 * challenge shared, global+format, then global shared. Falls back to the
 * built-in default copy when no row is saved. Returns null when the per-kind
 * toggle is off (any matching row disabled).
 */
export async function resolveTemplate(kind, challengeId, deps = {}) {
   const db = deps.db || prisma;
   const format = normalizeAnnouncementFormat(kind, deps.format ?? null);

   const rows = await db.announcementTemplate.findMany({
      where: {
         kind,
         OR: [{ challengeId }, { challengeId: null }],
      },
   });

   // Additive kill switches: a disabled shared or format row mutes the kind.
   if (!isAnnouncementEnabled(rows, challengeId, format)) return null;

   const row = pickAnnouncementTemplate(rows, challengeId, format);
   if (row) return row;

   const fallback = getDefaultAnnouncementTemplate(kind, format);
   if (!fallback) return null;

   return {
      id: `default:${kind}:${format ?? "ALL"}`,
      kind,
      format,
      challengeId: null,
      enabled: true,
      channelId: null,
      title: fallback.title,
      body: fallback.body,
      color: fallback.color ?? null,
   };
}

/**
 * Renders a template row into the immutable payload snapshot stored in the outbox.
 * Announcements are plain Discord messages (title line + body), not embeds.
 */
export function buildAnnouncementPayload(template, vars = {}) {
   return {
      version: ANNOUNCEMENT_PAYLOAD_VERSION,
      kind: template.kind,
      title: renderAnnouncementTemplate(template.title, vars),
      description: renderAnnouncementTemplate(template.body, vars),
   };
}

export function buildTemplateVars(challenge, extra = {}) {
   const vars = buildAnnouncementVars({
      kind: extra.kind || ANNOUNCEMENT_KINDS.CHALLENGE_CREATED,
      challenge: {
         id: challenge?.id ?? "",
         title: challenge?.title || "Challenge",
         format: challenge?.format ?? null,
         startAt: challenge?.startAt ?? null,
         endAt: challenge?.endAt ?? null,
         hostId: challenge?.hostId ?? null,
         resultsLockedAt: challenge?.resultsLockedAt ?? null,
         punishmentPfpUrl: challenge?.punishmentPfpUrl ?? null,
      },
      teams: extra.teams,
      participants: extra.participants,
      settings: extra.settings,
   });

   const merged = { ...vars };
   if (
      extra.participantCount !== undefined &&
      extra.participantCount !== null
   ) {
      merged.participantCount = String(extra.participantCount);
   }
   if (extra.teamCount !== undefined && extra.teamCount !== null) {
      merged.teamCount = String(extra.teamCount);
   }
   return merged;
}

/**
 * Short format label used in announcement copy ("It's DUO week everyone!!").
 */
export function formatChallengeFormat(format) {
   switch (format) {
      case "DUOS":
         return "DUO";
      case "SOLOS":
         return "SOLO";
      case "TEAM_VS_TEAM":
         return "TEAM";
      default:
         return "CHALLENGE";
   }
}

/**
 * Inserts one outbox row idempotently. The unique dedupeKey means repeated
 * ingest ticks (or multiple bot instances) can never duplicate an announcement.
 *
 * @returns {Promise<number>} number of rows actually inserted (0 or 1)
 */
export async function enqueueAnnouncement(
   { kind, challengeId = null, channelId, payload, dedupeKey },
   deps = {}
) {
   const db = deps.db || prisma;
   const log = deps.log || logger;

   if (!channelId) {
      log.warn("announcement_skipped", {
         kind,
         challengeId,
         cause: "no_channel",
      });
      return 0;
   }

   return bestEffort(
      async () => {
         const result = await db.announcementOutbox.createMany({
            data: [{ kind, challengeId, channelId, payload, dedupeKey }],
            skipDuplicates: true,
         });
         return result?.count || 0;
      },
      { kind, challengeId },
      log
   ).then((value) => value || 0);
}

/**
 * Resolves the template + channel and enqueues in one step.
 * Returns 1 when a row was inserted, 0 otherwise (dedupe/disabled/no channel).
 */
export async function announceChallengeEvent(
   { kind, challenge, vars, dedupeKey, channelId },
   deps = {}
) {
   const log = deps.log || logger;

   const template = await bestEffort(
      () =>
         resolveTemplate(kind, challenge?.id, {
            ...deps,
            format: challenge?.format ?? null,
         }),
      { kind, challengeId: challenge?.id },
      log
   );
   if (!template) return 0;

   return enqueueAnnouncement(
      {
         kind,
         challengeId: challenge?.id ?? null,
         channelId: template.channelId || channelId || null,
         payload: buildAnnouncementPayload(template, vars),
         dedupeKey,
      },
      deps
   );
}

export function dedupeKeyFor(kind, challengeId) {
   const prefix = {
      CHALLENGE_CREATED: "created",
      TEAM_FORMATION_DONE: "teamformed",
      CHALLENGE_STARTED: "started",
      CHALLENGE_ENDED: "ended",
   }[kind];
   return `${prefix}:${challengeId}`;
}

function isMilestoneAfterChallengeCreation(challenge, milestoneMs) {
   if (!challenge?.createdAt) return true;
   const createdAtMs = new Date(challenge.createdAt).getTime();
   if (!Number.isFinite(createdAtMs)) return true;
   return milestoneMs > createdAtMs;
}

/**
 * Pure: is the started announcement due for this challenge?
 * Fires once startAt (+ startedOffsetSec) has passed, but never when the
 * scheduled start predates the challenge itself (e.g. default-rounded
 * start time at creation).
 */
export function isStartedDue(challenge, schedule, now) {
   if (!challenge?.startAt) return false;
   const offsetMs = normalizeOffset(schedule?.startedOffsetSec, 0);
   const startedAtMs = new Date(challenge.startAt).getTime() + offsetMs;
   if (!isMilestoneAfterChallengeCreation(challenge, startedAtMs)) return false;
   return new Date(now).getTime() >= startedAtMs;
}

/**
 * Pure: is the ended announcement due? Fires once endAt (+ endedOffsetSec)
 * has passed, but never when the scheduled end predates the challenge itself.
 */
export function isEndedDue(challenge, schedule, now) {
   if (!challenge?.endAt) return false;
   const offsetMs = normalizeOffset(schedule?.endedOffsetSec, 0);
   const endedAtMs = new Date(challenge.endAt).getTime() + offsetMs;
   if (!isMilestoneAfterChallengeCreation(challenge, endedAtMs)) return false;
   return new Date(now).getTime() >= endedAtMs;
}

/**
 * Pure: is the created announcement due? Fires immediately unless
 * createdLeadSec delays it (negative values announce ahead of creation).
 */
export function isCreatedDue(challenge, schedule, now) {
   const offsetMs = normalizeOffset(schedule?.createdLeadSec, 0);
   return (
      new Date(now).getTime() >=
      new Date(challenge.createdAt).getTime() + offsetMs
   );
}

/**
 * Reads the single scheduler config row (or nulls when absent).
 */
export async function getAnnouncementSchedule(deps = {}) {
   const db = deps.db || prisma;
   if (typeof db.announcementSchedule?.findUnique !== "function") return null;
   return db.announcementSchedule.findUnique({ where: { id: "default" } });
}

/**
 * Loads challenges the scheduler may need to announce about.
 * Window: [now - retention, now + one day].
 */
export async function getAnnouncementCandidates(now, deps = {}) {
   const db = deps.db || prisma;
   if (typeof db.challenge?.findMany !== "function") return [];

   const at = new Date(now).getTime();
   const lookaheadMs = DAY_MS;

   return db.challenge.findMany({
      where: {
         isDeleted: false,
         startAt: { lte: new Date(at + lookaheadMs) },
         endAt: { gte: new Date(at - 7 * DAY_MS) },
      },
      orderBy: { startAt: "desc" },
      take: 20,
   });
}

async function loadParticipants(db, challengeId) {
   if (typeof db?.challengeParticipant?.findMany !== "function") return [];
   try {
      return await db.challengeParticipant.findMany({
         where: { challengeId },
         select: { userId: true, teamId: true, isWithdrawn: true },
      });
   } catch {
      return [];
   }
}

async function loadExistingDedupeKeys(db, keys) {
   if (!keys.length) return new Set();
   if (typeof db?.announcementOutbox?.findMany !== "function") return new Set();
   try {
      const rows = await db.announcementOutbox.findMany({
         where: { dedupeKey: { in: keys } },
         select: { dedupeKey: true },
      });
      return new Set((rows || []).map((row) => row.dedupeKey));
   } catch {
      return new Set();
   }
}

/**
 * One scheduler pass: enqueue every due announcement.
 * Safe to run repeatedly; dedupe keys make it idempotent.
 */
export async function runAnnouncementTick({
   now = new Date(),
   settings,
   deps = {},
} = {}) {
   const log = deps.log || logger;
   const db = deps.db || prisma;

   if (settings && settings.announcementsEnabled === false) {
      return { skipped: true, reason: "disabled", enqueued: 0 };
   }

   const schedule = await getAnnouncementSchedule(deps);
   if (schedule && schedule.enabled === false) {
      return { skipped: true, reason: "schedule_disabled", enqueued: 0 };
   }

   const channelId = settings?.announcementChannelId || null;
   const challenges = await getAnnouncementCandidates(now, deps);
   let enqueued = 0;

   for (const challenge of challenges) {
      const participants = await loadParticipants(db, challenge.id);

      const events = [
         {
            kind: ANNOUNCEMENT_KINDS.CHALLENGE_CREATED,
            due: isCreatedDue(challenge, schedule, now),
         },
         {
            kind: ANNOUNCEMENT_KINDS.TEAM_FORMATION_DONE,
            due: isTeamFormationDone(challenge, participants),
         },
         {
            kind: ANNOUNCEMENT_KINDS.CHALLENGE_STARTED,
            due: isStartedDue(challenge, schedule, now),
         },
         {
            kind: ANNOUNCEMENT_KINDS.CHALLENGE_ENDED,
            due: isEndedDue(challenge, schedule, now),
         },
      ].filter((event) => event.due);

      if (events.length === 0) continue;

      const existingKeys = await loadExistingDedupeKeys(
         db,
         events.map((event) => dedupeKeyFor(event.kind, challenge.id))
      );

      for (const event of events) {
         const dedupeKey = dedupeKeyFor(event.kind, challenge.id);
         if (existingKeys.has(dedupeKey)) continue;

         const template = await bestEffort(
            () =>
               resolveTemplate(event.kind, challenge.id, {
                  ...deps,
                  format: challenge.format ?? null,
               }),
            { kind: event.kind, challengeId: challenge.id },
            log
         );
         if (!template) continue;

         const targetChannel = template.channelId || channelId || null;
         if (!targetChannel) continue;

         let vars = await loadAnnouncementVars({
            db,
            challengeId: challenge.id,
            kind: event.kind,
            settings,
            log,
         }).catch((error) => {
            log.warn("announcement_vars_failed", {
               challengeId: challenge.id,
               kind: event.kind,
               error: error?.message || String(error),
            });
            return null;
         });
         if (!vars) {
            vars = buildTemplateVars(challenge, {});
         }

         enqueued += await enqueueAnnouncement(
            {
               kind: event.kind,
               challengeId: challenge.id,
               channelId: targetChannel,
               payload: buildAnnouncementPayload(template, vars),
               dedupeKey,
            },
            deps
         );
      }
   }

   log.info("announcement_tick_completed", {
      candidates: challenges.length,
      enqueued,
   });
   return { skipped: false, enqueued, candidates: challenges.length };
}

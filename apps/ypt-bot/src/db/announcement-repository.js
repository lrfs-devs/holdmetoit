import { prisma } from "./client.js";
import { logger } from "../lib/logger.js";
import {
   ANNOUNCEMENT_PAYLOAD_VERSION,
   buildAnnouncementVars,
   getDefaultAnnouncementTemplate,
   isAnnouncementEnabled,
   normalizeAnnouncementFormat,
   pickAnnouncementTemplate,
   renderAnnouncementTemplate,
} from "@holdmetoit/discord/announcement";
import { loadAnnouncementVars } from "../announcement/vars.js";

export const ANNOUNCEMENT_KINDS = Object.freeze({
   CHALLENGE_CREATED: "CHALLENGE_CREATED",
   TEAM_FORMATION_DONE: "TEAM_FORMATION_DONE",
   CHALLENGE_STARTED: "CHALLENGE_STARTED",
   CHALLENGE_ENDED: "CHALLENGE_ENDED",
   ENROLLMENT_REMINDER: "ENROLLMENT_REMINDER",
});

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const DEFAULT_ENROLLMENT_REMINDER_LEAD_HOURS = 12;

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

function getReminderLeadHours(settings) {
   const raw = Number(settings?.enrollmentReminderLeadHours);
   if (!Number.isFinite(raw)) return DEFAULT_ENROLLMENT_REMINDER_LEAD_HOURS;
   return Math.min(168, Math.max(1, Math.floor(raw)));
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
      config: extra.config,
      missingUsers: extra.missingUsers,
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
      ENROLLMENT_REMINDER: "enrollment",
   }[kind];
   return `${prefix}:${challengeId}`;
}

/**
 * Pure: is the started announcement due for this challenge?
 * Fires once startAt (+ startedOffsetSec) has passed.
 */
export function isStartedDue(challenge, schedule, now) {
   if (!challenge?.startAt) return false;
   const offsetMs = normalizeOffset(schedule?.startedOffsetSec, 0);
   return (
      new Date(now).getTime() >=
      new Date(challenge.startAt).getTime() + offsetMs
   );
}

/**
 * Pure: is the ended announcement due? Fires once endAt (+ endedOffsetSec) passed.
 */
export function isEndedDue(challenge, schedule, now) {
   if (!challenge?.endAt) return false;
   const offsetMs = normalizeOffset(schedule?.endedOffsetSec, 0);
   return (
      new Date(now).getTime() >= new Date(challenge.endAt).getTime() + offsetMs
   );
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
 * Pure: team formation is "done" for team formats once every participant
 * (except withdrawn ones) is assigned to a team and at least one exists.
 * Solo challenges and empty rosters never emit it.
 */
export function isTeamFormationDone(challenge, participants) {
   if (!challenge?.format || challenge.format === "SOLOS") return false;
   const active = (participants || []).filter((p) => !p.isWithdrawn);
   if (active.length === 0) return false;
   return active.every((p) => Boolean(p.teamId));
}

/**
 * Pure: is the missing-enrollment reminder due? Fires between
 * `startAt - enrollmentReminderLeadHours` and `startAt` for upcoming unlocked
 * challenges.
 */
export function isEnrollmentReminderDue(challenge, settings, now) {
   if (!challenge?.startAt) return false;
   if (challenge.resultsLockedAt) return false;
   const startMs = new Date(challenge.startAt).getTime();
   const nowMs = new Date(now).getTime();
   if (!Number.isFinite(startMs) || !Number.isFinite(nowMs)) return false;
   const leadMs = getReminderLeadHours(settings) * HOUR_MS;
   return nowMs >= startMs - leadMs && nowMs < startMs;
}

/**
 * Website users (with a Discord ID) who are not enrolled as participants in
 * the upcoming challenge. Excludes the host and staff roles.
 */
export async function getMissingEnrollmentUsers(
   challenge,
   participants,
   deps = {}
) {
   const db = deps.db || prisma;
   const log = deps.log || logger;
   if (typeof db?.user?.findMany !== "function") return [];

   const excluded = new Set(
      (participants || [])
         .map((participant) => participant?.userId)
         .filter(Boolean)
   );
   if (challenge?.hostId) excluded.add(challenge.hostId);

   const where = {
      discordId: { not: null },
      role: { notIn: ["ADMIN", "DEV"] },
      ...(excluded.size ? { id: { notIn: Array.from(excluded) } } : {}),
   };

   const users = await bestEffort(
      () =>
         db.user.findMany({
            where,
            select: { discordId: true, displayName: true, username: true },
         }),
      { challengeId: challenge?.id, query: "missingEnrollmentUsers" },
      log
   );

   return (users || [])
      .filter((user) => user?.discordId)
      .map((user) => ({
         discordId: user.discordId,
         displayName: user.displayName || user.username || null,
      }))
      .sort((a, b) => String(a.discordId).localeCompare(String(b.discordId)));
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
 * Window: [now - retention, now + lookahead] where lookahead covers the
 * enrollment reminder lead time (at least one day).
 */
export async function getAnnouncementCandidates(now, deps = {}) {
   const db = deps.db || prisma;
   if (typeof db.challenge?.findMany !== "function") return [];

   const at = new Date(now).getTime();
   const leadMs = getReminderLeadHours(deps.settings) * HOUR_MS;
   const lookaheadMs = Math.max(DAY_MS, leadMs);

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
   const challenges = await getAnnouncementCandidates(now, {
      ...deps,
      settings,
   });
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
         {
            kind: ANNOUNCEMENT_KINDS.ENROLLMENT_REMINDER,
            due: isEnrollmentReminderDue(challenge, settings, now),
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

         let extra = {};
         if (event.kind === ANNOUNCEMENT_KINDS.ENROLLMENT_REMINDER) {
            const missingUsers = await getMissingEnrollmentUsers(
               challenge,
               participants,
               deps
            );
            if (missingUsers.length === 0) {
               log.info("announcement_enrollment_reminder_skipped", {
                  challengeId: challenge.id,
                  cause: "no_missing_users",
               });
               continue;
            }
            extra = { missingUsers };
         }

         let vars = await loadAnnouncementVars({
            db,
            challengeId: challenge.id,
            kind: event.kind,
            settings,
            extra,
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

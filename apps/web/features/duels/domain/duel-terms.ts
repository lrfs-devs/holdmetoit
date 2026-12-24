import { DEFAULT_OBSIDIAN_TEAM_COLORS } from "@/features/challenges/domain/team-colors";
import {
   MAX_COUNTED_DAILY_STUDY_SECONDS,
   MIN_WEEKLY_TARGET_SECONDS,
} from "@/features/study-logs/domain/duration";
import { DuelRuleError } from "./duel.types";

/**
 * Pure rules for what a duel is made of: its terms, its calendar, and the
 * names of its two single-member teams (Law L1). Zero framework imports
 * (Law L7); all time is UTC (Law L8).
 */

/** Study logs are per UTC day, so a duel is a whole number of days. */
export const MIN_DUEL_DAYS = 1;
export const MAX_DUEL_DAYS = 14;
/** Mirrors the platform minimum target (1 hour). */
export const MIN_DUEL_TARGET_SECONDS = MIN_WEEKLY_TARGET_SECONDS;
export const MAX_DUEL_TITLE_LENGTH = 60;
/** How long an invite stays acceptable. */
export const DUEL_INVITE_TTL_HOURS = 72;
/**
 * After an opponent declines, the same challenger must wait this long before
 * inviting them again, so a "no" cannot be answered with a stream of DMs.
 */
export const DUEL_DECLINE_COOLDOWN_HOURS = 24;
/** Unanswered invites one user may have out at once (spam bound). */
export const MAX_PENDING_OUTGOING_DUELS = 10;
/** Blue vs amber, two entries of the platform palette that read clearly apart. */
export const DUEL_TEAM_COLORS = ["#3b82f6", "#d9822b"] as const;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MAX_TEAM_NAME_LENGTH = 32;
const MAX_ARENA_TITLE_LENGTH = 80;
const FALLBACK_LABEL = "Player";

// Keep the palette import honest: the duel colors must stay platform colors.
if (!DEFAULT_OBSIDIAN_TEAM_COLORS.includes(DUEL_TEAM_COLORS[0])) {
   throw new Error("DUEL_TEAM_COLORS[0] must come from the team palette");
}
if (!DEFAULT_OBSIDIAN_TEAM_COLORS.includes(DUEL_TEAM_COLORS[1])) {
   throw new Error("DUEL_TEAM_COLORS[1] must come from the team palette");
}

export interface DuelTermsInput {
   durationDays: number;
   /** Whole-duel target for EACH duelist, in seconds. */
   targetSeconds: number;
   title?: string | null;
}

export interface DuelTerms {
   durationDays: number;
   targetSeconds: number;
   title: string | null;
}

export type DuelTermsErrorCode =
   "INVALID_DURATION" | "INVALID_TARGET" | "TARGET_TOO_HIGH" | "TITLE_TOO_LONG";

export type DuelTermsResult =
   | { ok: true; terms: DuelTerms }
   | { ok: false; code: DuelTermsErrorCode; message: string };

/** Single line, collapsed whitespace, no control characters. */
function toSingleLine(value: string): string {
   return value
      .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
}

function truncate(value: string, maxLength: number): string {
   return Array.from(value).slice(0, maxLength).join("").trim();
}

/**
 * Validates and normalises a duel's terms. The target must be reachable: at
 * most `durationDays` times the platform's daily counted cap.
 */
export function validateDuelTerms(
   input: DuelTermsInput,
   maxDailySeconds: number = MAX_COUNTED_DAILY_STUDY_SECONDS
): DuelTermsResult {
   const { durationDays, targetSeconds } = input;

   if (
      !Number.isInteger(durationDays) ||
      durationDays < MIN_DUEL_DAYS ||
      durationDays > MAX_DUEL_DAYS
   ) {
      return {
         ok: false,
         code: "INVALID_DURATION",
         message: `A duel lasts between ${MIN_DUEL_DAYS} and ${MAX_DUEL_DAYS} whole days.`,
      };
   }

   if (
      !Number.isInteger(targetSeconds) ||
      targetSeconds < MIN_DUEL_TARGET_SECONDS
   ) {
      return {
         ok: false,
         code: "INVALID_TARGET",
         message: "The target must be at least 1 hour.",
      };
   }

   const maxTarget = durationDays * maxDailySeconds;
   if (targetSeconds > maxTarget) {
      return {
         ok: false,
         code: "TARGET_TOO_HIGH",
         message: `That target is more than can be counted in ${durationDays} ${durationDays === 1 ? "day" : "days"}.`,
      };
   }

   const title = toSingleLine(input.title ?? "");
   if (Array.from(title).length > MAX_DUEL_TITLE_LENGTH) {
      return {
         ok: false,
         code: "TITLE_TOO_LONG",
         message: `The title can be at most ${MAX_DUEL_TITLE_LENGTH} characters.`,
      };
   }

   return {
      ok: true,
      terms: {
         durationDays,
         targetSeconds,
         title: title.length > 0 ? title : null,
      },
   };
}

export interface DuelSchedule {
   startAt: Date;
   /** The last millisecond of the final UTC day. */
   endAt: Date;
}

/**
 * A duel starts at the next UTC midnight after it is accepted, so nobody has
 * a head start from hours already logged today, and covers `durationDays`
 * whole UTC days.
 *
 * `endAt` is the final millisecond of the last day, not the next midnight:
 * study-log ingestion treats the day containing `endAt` as inside a challenge
 * (`endAt >= startOfDay`), so a midnight end would claim an extra day.
 */
export function computeDuelSchedule(
   acceptedAt: Date,
   durationDays: number
): DuelSchedule {
   if (
      !Number.isInteger(durationDays) ||
      durationDays < MIN_DUEL_DAYS ||
      durationDays > MAX_DUEL_DAYS
   ) {
      throw new DuelRuleError(
         `A duel lasts between ${MIN_DUEL_DAYS} and ${MAX_DUEL_DAYS} whole days.`,
         "INVALID_TERMS"
      );
   }
   if (Number.isNaN(acceptedAt.getTime())) {
      throw new DuelRuleError("Invalid acceptance time.", "INVALID_TERMS");
   }

   const startMs = Date.UTC(
      acceptedAt.getUTCFullYear(),
      acceptedAt.getUTCMonth(),
      acceptedAt.getUTCDate() + 1
   );

   return {
      startAt: new Date(startMs),
      endAt: new Date(startMs + durationDays * DAY_MS - 1),
   };
}

/** When a decline at `respondedAt` stops blocking a re-invite. */
export function computeDeclineCooldownEnd(respondedAt: Date): Date {
   return new Date(
      respondedAt.getTime() + DUEL_DECLINE_COOLDOWN_HOURS * HOUR_MS
   );
}

/** When a freshly sent invite stops being acceptable. */
export function computeInviteExpiry(sentAt: Date): Date {
   return new Date(sentAt.getTime() + DUEL_INVITE_TTL_HOURS * HOUR_MS);
}

const startOfUtcDay = (date: Date): number =>
   Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      0,
      0,
      0,
      0
   );

/**
 * The first and last instant of the UTC days a window touches. Study-log
 * ingestion decides which challenge a day's hours belong to with exactly
 * these bounds (`startAt <= endOfDay` and `endAt >= startOfDay`), so queries
 * that look for conflicting challenges must use them too.
 */
export function getWindowDayBounds(window: { startAt: Date; endAt: Date }): {
   from: Date;
   to: Date;
} {
   return {
      from: new Date(startOfUtcDay(window.startAt)),
      to: new Date(startOfUtcDay(window.endAt) + DAY_MS - 1),
   };
}

/**
 * Do two challenge windows share a UTC day? Mirrors study-log ingestion, the
 * rule that decides which challenge a day's hours are credited to.
 */
export function windowsShareAUtcDay(
   a: { startAt: Date; endAt: Date },
   b: { startAt: Date; endAt: Date }
): boolean {
   const boundsA = getWindowDayBounds(a);
   const boundsB = getWindowDayBounds(b);

   return (
      a.startAt.getTime() <= boundsB.to.getTime() &&
      a.endAt.getTime() >= boundsB.from.getTime() &&
      b.startAt.getTime() <= boundsA.to.getTime() &&
      b.endAt.getTime() >= boundsA.from.getTime()
   );
}

export interface DuelUserLabel {
   username?: string | null;
   displayName?: string | null;
}

function labelFor(user: DuelUserLabel): string {
   const raw =
      toSingleLine(user.displayName ?? "") || toSingleLine(user.username ?? "");
   return truncate(raw, MAX_TEAM_NAME_LENGTH) || FALLBACK_LABEL;
}

/**
 * Names for the two single-member teams. Active team names must be unique per
 * challenge case-insensitively, so identical names are told apart by role.
 */
export function buildDuelTeamNames(
   challenger: DuelUserLabel,
   opponent: DuelUserLabel
): readonly [string, string] {
   const a = labelFor(challenger);
   const b = labelFor(opponent);

   if (a.toLowerCase() === b.toLowerCase()) {
      return [`${a} (challenger)`, `${b} (opponent)`];
   }
   return [a, b];
}

/** The arena's title: the custom title, or "A vs B". */
export function buildDuelChallengeTitle(
   title: string | null | undefined,
   teamNames: readonly [string, string]
): string {
   const custom = toSingleLine(title ?? "");
   const base = custom || `${teamNames[0]} vs ${teamNames[1]}`;
   return truncate(base, MAX_ARENA_TITLE_LENGTH);
}

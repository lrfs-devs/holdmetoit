/**
 * Version of the announcement payload stored in `AnnouncementOutbox.payload`
 * and understood by the Tasker dispatcher. Bump only on breaking changes.
 */
export const ANNOUNCEMENT_PAYLOAD_VERSION = 1;

export const ANNOUNCEMENT_KINDS = [
   "CHALLENGE_CREATED",
   "TEAM_FORMATION_DONE",
   "CHALLENGE_STARTED",
   "CHALLENGE_ENDED",
] as const;

export type AnnouncementKind = (typeof ANNOUNCEMENT_KINDS)[number];

/**
 * True when a team-format challenge has at least one non-withdrawn participant
 * and every active participant is assigned to a team. SOLOS and empty rosters
 * never qualify.
 */
export function isTeamFormationDone(
   challenge: { format?: string | null } | null | undefined,
   participants:
      | ReadonlyArray<{
           teamId?: string | null;
           isWithdrawn?: boolean | null;
        }>
      | null
      | undefined
): boolean {
   if (!challenge?.format || challenge.format === "SOLOS") return false;
   const active = (participants || []).filter((p) => !p.isWithdrawn);
   if (active.length === 0) return false;
   return active.every((p) => Boolean(p.teamId));
}

/**
 * Self-contained snapshot rendered by the Tasker bot. It never references the
 * database, so an announcement still renders after the challenge is deleted.
 */
export interface AnnouncementPayload {
   version: number;
   kind: AnnouncementKind;
   title: string;
   description: string;
}

export type AnnouncementTemplateVars = Record<
   string,
   string | number | null | undefined
>;

/** Discord's hard limit for a plain message's text content. */
export const MESSAGE_CONTENT_MAX = 2000;

export function safeTruncate(value: string, max: number, suffix = "…"): string {
   if (value.length <= max) return value;
   return value.slice(0, Math.max(0, max - suffix.length)) + suffix;
}

/**
 * Replaces `{placeholder}` tokens in `text` with values from `vars`.
 * Unknown placeholders are left untouched so admins notice typos.
 */
export function renderAnnouncementTemplate(
   text: string,
   vars: AnnouncementTemplateVars
): string {
   return text.replace(/\{(\w+)\}/g, (match, key: string) => {
      const value = vars?.[key];
      return value === null || value === undefined ? match : String(value);
   });
}

/** Discord role mention syntax, e.g. `<@&123456789012345678>`. */
const ROLE_MENTION_PATTERN = /<@&(\d{17,20})>/g;

/** Discord user mention syntax, e.g. `<@123456789012345678>` or `<@!123...>`. */
const USER_MENTION_PATTERN = /<@!?(\d{17,20})>/g;

/** Discord's allowed_mentions cap per id category. */
const MAX_ALLOWED_MENTIONS_PER_TYPE = 100;

/**
 * Shortcodes like `:check-in:` are Discord *client* autocomplete; bots must send
 * the resolved `<:name:id>` form. This finds the shortcodes an admin typed so
 * the caller can resolve them against its emoji registry.
 */
export function extractEmojiShortcodes(text: string): string[] {
   const names = new Set<string>();
   for (const match of text.matchAll(/(?<!:):([a-z0-9_+-]{2,64}):(?!:)/gi)) {
      names.add(match[1]!.toLowerCase());
   }
   return [...names];
}

/**
 * Replaces `:name:` shortcodes present in `resolved` with their Discord markup
 * (`<:name:id>` or `<a:name:id>`). Unknown names are left untouched.
 */
export function replaceEmojiShortcodes(
   text: string,
   resolved: Record<string, string>
): string {
   return text.replace(
      /(?<!:):([a-z0-9_+-]{2,64}):(?!:)/gi,
      (match, name: string) => resolved[name.toLowerCase()] ?? match
   );
}

/**
 * Lists the role IDs mentioned with `<@&id>` syntax.
 */
export function extractRoleMentionIds(text: string): string[] {
   return [
      ...new Set([...text.matchAll(ROLE_MENTION_PATTERN)].map((m) => m[1]!)),
   ];
}

/**
 * Lists the user IDs mentioned with `<@id>` or `<@!id>` syntax.
 */
export function extractUserMentionIds(text: string): string[] {
   return [
      ...new Set([...text.matchAll(USER_MENTION_PATTERN)].map((m) => m[1]!)),
   ];
}

export interface AnnouncementAllowedMentions {
   parse: [];
   roles?: string[];
   users?: string[];
}

/**
 * Restricts allowed mentions to the roles and users actually referenced in the
 * message, so `@everyone`/`@here` can never be pinged by announcement text.
 */
export function buildAnnouncementAllowedMentions(
   text: string
): AnnouncementAllowedMentions {
   const roles = extractRoleMentionIds(text).slice(
      0,
      MAX_ALLOWED_MENTIONS_PER_TYPE
   );
   const users = extractUserMentionIds(text).slice(
      0,
      MAX_ALLOWED_MENTIONS_PER_TYPE
   );

   const allowed: AnnouncementAllowedMentions = { parse: [] };
   if (roles.length) allowed.roles = roles;
   if (users.length) allowed.users = users;
   return allowed;
}

/**
 * Minimal shape of an announcement template row as stored per
 * (kind, challengeId, format). Kept structural so web, ypt-bot and tests can
 * share the resolution policy without importing Prisma.
 */
export interface AnnouncementTemplateLike {
   challengeId: string | null;
   format?: string | null;
   enabled?: boolean | null;
}

/** Every announcement kind uses the challenge's format when resolving templates. */
export function normalizeAnnouncementFormat<
   T extends string | null | undefined,
>(_kind: string, format: T): Exclude<T, undefined> | null {
   return (format ?? null) as Exclude<T, undefined> | null;
}

/**
 * Picks the most specific template for copy: challenge+format, challenge
 * shared, global+format, then global shared.
 */
export function pickAnnouncementTemplate<T extends AnnouncementTemplateLike>(
   templates: readonly T[],
   challengeId: string | null,
   format: string | null
): T | null {
   const find = (
      challenge: string | null,
      templateFormat: string | null
   ): T | undefined =>
      templates.find(
         (row) =>
            row.challengeId === challenge &&
            (row.format ?? null) === templateFormat
      );

   return (
      find(challengeId, format) ??
      find(challengeId, null) ??
      find(null, format) ??
      find(null, null) ??
      null
   );
}

/**
 * Toggles are additive kill switches: a kind is sent only when every matching
 * row (global/shared and any more specific override) is enabled. Turning the
 * per-kind toggle off therefore silences that kind for every format, while a
 * single format can still be muted on its own.
 */
export function isAnnouncementEnabled(
   templates: readonly AnnouncementTemplateLike[],
   challengeId: string | null,
   format: string | null
): boolean {
   return templates
      .filter(
         (row) =>
            (row.challengeId === challengeId || row.challengeId === null) &&
            ((row.format ?? null) === format || (row.format ?? null) === null)
      )
      .every((row) => row.enabled !== false);
}

/**
 * Composes the plain Discord message: the title line followed by the body.
 * Does not truncate; use `splitAnnouncementContent` / `buildAnnouncementMessages`
 * to split long content into Discord-sized messages.
 */
export function buildAnnouncementContent(payload: AnnouncementPayload): string {
   const title = payload.title.trim();
   const body = payload.description.trim();
   return title ? `${title}\n\n${body}` : body;
}

/** Protected Discord tokens that must never be split mid-token. */
const PROTECTED_TOKEN_PATTERN =
   /<[@#][!&]?\d{17,20}>|<a?:[a-z0-9_+-]{2,64}:\d+>|https?:\/\/\S+|\[[^\]]+\]\([^)]+\)/gi;

function snapCutOutOfProtectedTokens(text: string, cut: number): number {
   for (const match of text.matchAll(PROTECTED_TOKEN_PATTERN)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (cut > start && cut < end) {
         // If the token starts at the very beginning, cutting before it makes
         // no progress; fall back to the requested hard cut.
         return start > 0 ? start : cut;
      }
   }
   return cut;
}

function findSplitIndex(text: string, max: number): number {
   const window = text.slice(0, max);

   const candidates: number[] = [];
   const para = window.lastIndexOf("\n\n");
   if (para > 0) candidates.push(para + 2);
   const line = window.lastIndexOf("\n");
   if (line > 0) candidates.push(line + 1);
   const space = window.lastIndexOf(" ");
   if (space > 0) candidates.push(space + 1);

   for (const candidate of candidates) {
      if (candidate <= 0 || candidate > max) continue;
      const snapped = snapCutOutOfProtectedTokens(text, candidate);
      if (snapped > 0 && snapped <= max) return snapped;
   }

   return Math.max(1, Math.min(max, snapCutOutOfProtectedTokens(text, max)));
}

/**
 * Splits a message into Discord-sized chunks (<= 2,000 chars by default),
 * preferring paragraph, line and word boundaries while keeping mentions,
 * custom emojis, URLs and markdown links intact.
 */
export function splitAnnouncementContent(
   content: string,
   max: number = MESSAGE_CONTENT_MAX
): string[] {
   const limit = Math.max(1, Math.floor(max));
   const normalized = content.replace(/\r\n/g, "\n");

   if (normalized.length <= limit) {
      return normalized.trim().length > 0 ? [normalized.trim()] : [];
   }

   const chunks: string[] = [];
   let remaining = normalized;

   while (remaining.length > limit) {
      const cut = findSplitIndex(remaining, limit);
      const chunk = remaining.slice(0, cut).replace(/\s+$/, "");
      if (chunk.trim().length > 0) chunks.push(chunk);
      remaining = remaining.slice(cut).replace(/^\s+/, "");
   }

   if (remaining.trim().length > 0) {
      chunks.push(remaining.trim());
   }

   return chunks;
}

/** Builds the full list of Discord messages for an announcement payload. */
export function buildAnnouncementMessages(
   payload: AnnouncementPayload
): string[] {
   return splitAnnouncementContent(buildAnnouncementContent(payload));
}

function isNonEmptyString(value: unknown): value is string {
   return typeof value === "string" && value.trim().length > 0;
}

/**
 * Validates an untrusted JSON payload (Prisma `Json` column) before rendering.
 * Returns null instead of throwing so the dispatcher can dead-letter cleanly.
 */
export function parseAnnouncementPayload(
   input: unknown
): AnnouncementPayload | null {
   if (!input || typeof input !== "object" || Array.isArray(input)) return null;

   const candidate = input as Record<string, unknown>;
   if (candidate.version !== ANNOUNCEMENT_PAYLOAD_VERSION) return null;
   if (
      typeof candidate.kind !== "string" ||
      !(ANNOUNCEMENT_KINDS as readonly string[]).includes(candidate.kind)
   ) {
      return null;
   }
   if (
      !isNonEmptyString(candidate.title) ||
      !isNonEmptyString(candidate.description)
   ) {
      return null;
   }

   return {
      version: ANNOUNCEMENT_PAYLOAD_VERSION,
      kind: candidate.kind as AnnouncementKind,
      title: candidate.title,
      description: candidate.description,
   };
}

export * from "./announcement-templates.js";
export * from "./announcement-vars.js";

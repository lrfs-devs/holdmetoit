import type { AnnouncementGuildEmojiOption } from "./announcement.types";

export interface EmojiQuery {
   /** Index of the triggering `:` in the text. */
   start: number;
   /** Caret index where the query ends. */
   end: number;
   /** Text typed after `:` (may be empty right after typing the colon). */
   query: string;
}

const EMOJI_QUERY_PATTERN = /(?:^|\s):([a-z0-9_+-]*)$/i;

/**
 * Detects an active emoji query immediately before the caret.
 * Requires the `:` to be at the start of the text or preceded by whitespace,
 * so URLs, timestamps and existing custom emoji markup do not trigger it.
 */
export function getEmojiQuery(text: string, caret: number): EmojiQuery | null {
   const safeCaret = Math.max(0, Math.min(caret, text.length));
   const before = text.slice(0, safeCaret);
   const match = EMOJI_QUERY_PATTERN.exec(before);
   if (!match) return null;

   const query = match[1] ?? "";
   const token = `:${query}`;
   return {
      start: before.length - token.length,
      end: safeCaret,
      query,
   };
}

/**
 * Filters guild emojis by name, putting prefix matches before substring
 * matches and sorting alphabetically within each group.
 */
export function filterGuildEmojis(
   emojis: readonly AnnouncementGuildEmojiOption[],
   query: string
): AnnouncementGuildEmojiOption[] {
   const sorted = [...emojis].sort((a, b) => a.name.localeCompare(b.name));
   const needle = query.trim().toLowerCase();
   if (!needle) return sorted;

   const prefixMatches: AnnouncementGuildEmojiOption[] = [];
   const substringMatches: AnnouncementGuildEmojiOption[] = [];

   for (const emoji of sorted) {
      const name = emoji.name.toLowerCase();
      if (name.startsWith(needle)) {
         prefixMatches.push(emoji);
      } else if (name.includes(needle)) {
         substringMatches.push(emoji);
      }
   }

   return [...prefixMatches, ...substringMatches];
}

/** Builds canonical Discord custom emoji markup (`<:name:id>` / `<a:name:id>`). */
export function toDiscordEmojiMarkup(
   emoji: Pick<AnnouncementGuildEmojiOption, "name" | "id" | "animated">
): string {
   return `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`;
}

/**
 * Replaces an active `:query` before the caret with the selected emoji markup,
 * preserving text after the caret and returning the new caret position.
 */
export function insertEmojiAtQuery(
   text: string,
   caret: number,
   emoji: AnnouncementGuildEmojiOption
): { value: string; caret: number } {
   const safeCaret = Math.max(0, Math.min(caret, text.length));
   const query = getEmojiQuery(text, safeCaret);
   const start = query?.start ?? safeCaret;
   const end = query?.end ?? safeCaret;
   const suffix = text.slice(end);
   const needsTrailingSpace = suffix.length === 0 || !/^\s/.test(suffix);
   const insertion = `${toDiscordEmojiMarkup(emoji)}${needsTrailingSpace ? " " : ""}`;

   return {
      value: `${text.slice(0, start)}${insertion}${suffix}`,
      caret: start + insertion.length,
   };
}

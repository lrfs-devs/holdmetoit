import type { AnnouncementGuildRoleOption } from "./announcement.types";

export interface RoleQuery {
   /** Index of the `@` trigger. */
   start: number;
   /** Caret position at the end of the query. */
   end: number;
   query: string;
}

const ROLE_QUERY_PATTERN = /(?:^|\s)(@([^\s@]{0,64}))$/;

/**
 * Finds an active `@role` query immediately before the caret. Requires `@` at
 * the start of the text or after whitespace so emails and existing `<@&id>`
 * markup never trigger role completion.
 */
export function getRoleQuery(text: string, caret: number): RoleQuery | null {
   const before = text.slice(0, caret);
   const match = ROLE_QUERY_PATTERN.exec(before);
   if (!match) return null;
   const token = match[1]!;
   return {
      start: before.length - token.length,
      end: caret,
      query: match[2] ?? "",
   };
}

/**
 * Filters guild roles case-insensitively. Prefix matches rank first, then
 * substring matches, preserving Discord order inside each bucket.
 */
export function filterGuildRoles(
   roles: readonly AnnouncementGuildRoleOption[],
   query: string
): AnnouncementGuildRoleOption[] {
   const needle = query.trim().toLowerCase();
   if (!needle) return [...roles];

   const prefix: AnnouncementGuildRoleOption[] = [];
   const contains: AnnouncementGuildRoleOption[] = [];
   for (const role of roles) {
      const name = role.name.toLowerCase();
      if (name.startsWith(needle)) prefix.push(role);
      else if (name.includes(needle)) contains.push(role);
   }
   return [...prefix, ...contains];
}

export function toRoleMentionMarkup(
   role: Pick<AnnouncementGuildRoleOption, "id">
): string {
   return `<@&${role.id}>`;
}

export function insertRoleAtQuery(
   text: string,
   caret: number,
   role: Pick<AnnouncementGuildRoleOption, "id">
): { value: string; caret: number } {
   const safeCaret = Math.max(0, Math.min(caret, text.length));
   const query = getRoleQuery(text, safeCaret) ?? {
      start: safeCaret,
      end: safeCaret,
      query: "",
   };
   const suffix = text.slice(query.end);
   const needsTrailingSpace = suffix.length === 0 || !/^\s/.test(suffix);
   const insertion = `${toRoleMentionMarkup(role)}${needsTrailingSpace ? " " : ""}`;
   const value = `${text.slice(0, query.start)}${insertion}${suffix}`;
   return { value, caret: query.start + insertion.length };
}

export function roleColorHex(color: number): string | null {
   if (!Number.isFinite(color) || color <= 0) return null;
   return `#${color.toString(16).padStart(6, "0")}`;
}

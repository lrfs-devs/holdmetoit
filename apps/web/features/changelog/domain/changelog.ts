export type ChangelogAudience = "user" | "internal";

export type ChangelogAudienceFilter = "all" | "user" | "internal";

export type ChangelogRevisionScope = "user" | "all";

export interface ChangelogRevisions {
   user: string | null;
   all: string | null;
}

export interface ChangelogAudienceCounts {
   total: number;
   user: number;
   internal: number;
}

export interface ChangelogEntry {
   title: string;
   body: string;
   highlights?: string[];
   audience: ChangelogAudience;
}

export interface ChangelogGroup {
   date: string;
   entries: ChangelogEntry[];
}

const DATE_HEADING = /^##\s+(\d{4}-\d{2}-\d{2})\s*$/;
const ENTRY_HEADING = /^###\s+(.+?)(?:\s*\[(user|internal)\])?\s*$/i;
const BULLET = /^\s*[-*]\s+(.*)$/;

export function parseChangelogMarkdown(markdown: string): ChangelogGroup[] {
   const groups: ChangelogGroup[] = [];
   let group: ChangelogGroup | null = null;
   let entry: {
      title: string;
      audience: ChangelogAudience;
      text: string[];
      bullets: string[];
   } | null = null;

   const commitEntry = () => {
      if (!entry || !group) return;

      const body = entry.text.join(" ").replace(/\s+/g, " ").trim();
      group.entries.push({
         title: entry.title,
         body,
         audience: entry.audience,
         ...(entry.bullets.length > 0 ? { highlights: entry.bullets } : {}),
      });
      entry = null;
   };

   for (const rawLine of markdown.split(/\r?\n/)) {
      const line = rawLine.trimEnd();

      const dateMatch = DATE_HEADING.exec(line);
      if (dateMatch) {
         commitEntry();
         group = { date: dateMatch[1], entries: [] };
         groups.push(group);
         continue;
      }

      const entryMatch = ENTRY_HEADING.exec(line);
      if (entryMatch) {
         commitEntry();
         entry = {
            title: entryMatch[1].trim(),
            audience:
               (entryMatch[2]?.toLowerCase() as ChangelogAudience) ??
               "internal",
            text: [],
            bullets: [],
         };
         continue;
      }

      if (!entry) continue;

      const bulletMatch = BULLET.exec(line);
      if (bulletMatch) {
         entry.bullets.push(bulletMatch[1].trim());
         continue;
      }

      const text = line.trim();
      if (text.length > 0) {
         entry.text.push(text);
      }
   }

   commitEntry();

   return groups.filter(hasEntries);
}

export function sortGroupsByDate(
   groups: readonly ChangelogGroup[]
): ChangelogGroup[] {
   return [...groups].sort((a, b) => {
      if (a.date < b.date) return 1;
      if (a.date > b.date) return -1;
      return 0;
   });
}

export function selectVisibleGroups(
   groups: readonly ChangelogGroup[],
   isAdmin: boolean,
   audienceFilter: ChangelogAudienceFilter = "all"
): ChangelogGroup[] {
   return sortGroupsByDate(groups)
      .map((group) => ({
         date: group.date,
         entries: group.entries.filter((entry) => {
            if (!isAdmin) {
               return entry.audience === "user";
            }
            if (audienceFilter === "user") {
               return entry.audience === "user";
            }
            if (audienceFilter === "internal") {
               return entry.audience === "internal";
            }
            return true;
         }),
      }))
      .filter(hasEntries);
}

export function countAudienceEntries(
   groups: readonly ChangelogGroup[]
): ChangelogAudienceCounts {
   let total = 0;
   let user = 0;
   let internal = 0;

   for (const group of groups) {
      for (const entry of group.entries) {
         total += 1;
         if (entry.audience === "user") {
            user += 1;
         } else {
            internal += 1;
         }
      }
   }

   return { total, user, internal };
}

export function formatEntryDate(iso: string): string {
   const date = new Date(`${iso}T00:00:00Z`);
   if (Number.isNaN(date.getTime())) {
      return iso;
   }

   return new Intl.DateTimeFormat("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
   }).format(date);
}

export function hasEntries(group: ChangelogGroup): boolean {
   return group.entries.length > 0;
}

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function fnv1a32Hex(input: string): string {
   let hash = FNV_OFFSET_BASIS;
   for (let i = 0; i < input.length; i += 1) {
      hash ^= input.charCodeAt(i);
      hash = Math.imul(hash, FNV_PRIME);
   }
   return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Computes a deterministic, audience-scoped revision token from visible changelog groups.
 * Returns null when there are no visible entries for the given audience.
 */
export function computeChangelogRevision(
   groups: readonly ChangelogGroup[],
   isAdmin: boolean
): string | null {
   const visibleGroups = selectVisibleGroups(groups, isAdmin, "all");
   if (visibleGroups.length === 0) {
      return null;
   }

   const latestDate = visibleGroups[0].date;
   let entryCount = 0;
   const canonical = visibleGroups.map((group) => {
      entryCount += group.entries.length;
      return [
         group.date,
         group.entries.map((entry) => [
            entry.audience,
            entry.title,
            entry.body,
            entry.highlights ?? [],
         ]),
      ];
   });

   return `${latestDate}:${entryCount}:${fnv1a32Hex(JSON.stringify(canonical))}`;
}

/**
 * Computes revision tokens for both non-admin ("user") and admin ("all") audiences.
 */
export function getChangelogRevisions(
   groups: readonly ChangelogGroup[]
): ChangelogRevisions {
   return {
      user: computeChangelogRevision(groups, false),
      all: computeChangelogRevision(groups, true),
   };
}

/**
 * Selects the revision token matching the effective viewer's visibility.
 */
export function resolveViewerRevision(
   revisions: ChangelogRevisions | null | undefined,
   isAdmin: boolean
): string | null {
   if (!revisions) {
      return null;
   }
   return isAdmin ? (revisions.all ?? null) : (revisions.user ?? null);
}

/**
 * Returns true when an active revision exists that differs from the user's seen revision.
 */
export function hasUnreadChangelog(
   latestRevision: string | null,
   seenRevision: string | null
): boolean {
   return Boolean(latestRevision && latestRevision !== seenRevision);
}

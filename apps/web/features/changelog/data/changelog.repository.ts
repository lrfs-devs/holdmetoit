import fs from "node:fs";
import path from "node:path";

import {
   getChangelogRevisions,
   parseChangelogMarkdown,
   type ChangelogGroup,
   type ChangelogRevisions,
} from "@/features/changelog/domain/changelog";

let cachedChangelog: {
   filePath: string;
   mtimeMs: number;
   groups: ChangelogGroup[];
   revisions: ChangelogRevisions;
} | null = null;

function readChangelogSnapshot(): {
   groups: ChangelogGroup[];
   revisions: ChangelogRevisions;
} {
   const candidatePaths = [
      path.join(process.cwd(), "CHANGELOG.md"),
      path.resolve(process.cwd(), "../../CHANGELOG.md"),
      path.resolve(process.cwd(), "../CHANGELOG.md"),
   ];

   for (const filePath of candidatePaths) {
      let fd: number | undefined;
      try {
         fd = fs.openSync(/*turbopackIgnore: true*/ filePath, "r");
         const stats = fs.fstatSync(fd);
         if (!stats.isFile()) continue;

         const mtimeMs = stats.mtimeMs;
         if (
            cachedChangelog &&
            cachedChangelog.filePath === filePath &&
            cachedChangelog.mtimeMs === mtimeMs
         ) {
            return {
               groups: cachedChangelog.groups,
               revisions: cachedChangelog.revisions,
            };
         }

         const groups = parseChangelogMarkdown(fs.readFileSync(fd, "utf8"));
         const revisions = getChangelogRevisions(groups);
         cachedChangelog = { filePath, mtimeMs, groups, revisions };
         return { groups, revisions };
      } catch {
         // Continue searching candidate paths
      } finally {
         if (fd !== undefined) {
            try {
               fs.closeSync(fd);
            } catch {
               // Ignore descriptor close errors
            }
         }
      }
   }

   return { groups: [], revisions: { user: null, all: null } };
}

/**
 * Loads and parses CHANGELOG.md into date-grouped entries.
 */
export function getChangelogGroups(): ChangelogGroup[] {
   return readChangelogSnapshot().groups;
}

/**
 * Returns audience-scoped revision tokens for the current CHANGELOG.md file.
 */
export function getLatestChangelogRevisions(): ChangelogRevisions {
   return readChangelogSnapshot().revisions;
}

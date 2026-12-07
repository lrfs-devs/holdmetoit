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
      try {
         if (!fs.existsSync(/*turbopackIgnore: true*/ filePath)) continue;
         const mtimeMs = fs.statSync(
            /*turbopackIgnore: true*/ filePath
         ).mtimeMs;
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

         const groups = parseChangelogMarkdown(
            fs.readFileSync(/*turbopackIgnore: true*/ filePath, "utf8")
         );
         const revisions = getChangelogRevisions(groups);
         cachedChangelog = { filePath, mtimeMs, groups, revisions };
         return { groups, revisions };
      } catch {
         // Continue searching candidate paths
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

"use client";

import { useSyncExternalStore } from "react";

import {
   getSeenChangelogRevision,
   subscribeToSeenChangelogRevisions,
} from "@/features/changelog/data/changelog-storage";
import {
   hasUnreadChangelog,
   type ChangelogRevisionScope,
} from "@/features/changelog/domain/changelog";

const getServerSnapshot = () => false;

/**
 * Subscribes to localStorage seen-revision state and reports whether
 * the active changelog revision has not yet been viewed in this browser.
 */
export function useChangelogUnread(
   latestRevision: string | null,
   scope: ChangelogRevisionScope
): boolean {
   return useSyncExternalStore(
      subscribeToSeenChangelogRevisions,
      () => hasUnreadChangelog(latestRevision, getSeenChangelogRevision(scope)),
      getServerSnapshot
   );
}

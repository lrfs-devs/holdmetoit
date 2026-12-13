/**
 * Client-side localStorage persistence repository for seen changelog revisions.
 * Handles SSR safety, corrupted payloads, restricted storage fallback, and cross-tab sync.
 */

import type { ChangelogRevisionScope } from "@/features/changelog/domain/changelog";

export const CHANGELOG_SEEN_STORAGE_KEY = "holdmetoit:changelog_seen_revisions";
export const CHANGELOG_SEEN_UPDATED_EVENT = "holdmetoit:changelog-seen-updated";

export interface StoredChangelogSeenState {
   user: string | null;
   all: string | null;
}

const DEFAULT_SEEN_STATE: StoredChangelogSeenState = {
   user: null,
   all: null,
};

let memoryFallback: StoredChangelogSeenState | null = null;
let storageWriteFailed = false;

function isBrowser(): boolean {
   try {
      return (
         typeof window !== "undefined" &&
         typeof window.localStorage !== "undefined"
      );
   } catch {
      return false;
   }
}

function sanitizeRevisionValue(value: unknown): string | null {
   if (typeof value !== "string") {
      return null;
   }
   const trimmed = value.trim();
   return trimmed.length > 0 ? trimmed : null;
}

function sanitizeSeenState(value: unknown): StoredChangelogSeenState {
   if (!value || typeof value !== "object") {
      return { ...DEFAULT_SEEN_STATE };
   }
   const record = value as Record<string, unknown>;
   return {
      user: sanitizeRevisionValue(record.user),
      all: sanitizeRevisionValue(record.all),
   };
}

/**
 * Loads the user's seen changelog revisions from localStorage with memory fallback.
 */
export function loadSeenChangelogRevisions(): StoredChangelogSeenState {
   if (!isBrowser()) {
      return memoryFallback ?? { ...DEFAULT_SEEN_STATE };
   }

   if (storageWriteFailed && memoryFallback) {
      return memoryFallback;
   }

   let raw: string | null;
   try {
      raw = window.localStorage.getItem(CHANGELOG_SEEN_STORAGE_KEY);
   } catch {
      return memoryFallback ?? { ...DEFAULT_SEEN_STATE };
   }

   if (!raw) {
      memoryFallback = null;
      return { ...DEFAULT_SEEN_STATE };
   }

   try {
      const sanitized = sanitizeSeenState(JSON.parse(raw));
      memoryFallback = sanitized;
      return sanitized;
   } catch {
      return { ...DEFAULT_SEEN_STATE };
   }
}

/**
 * Returns the seen revision token for the specified viewer audience scope.
 */
export function getSeenChangelogRevision(
   scope: ChangelogRevisionScope
): string | null {
   return loadSeenChangelogRevisions()[scope];
}

/**
 * Persists seen changelog revisions to localStorage and notifies same-tab listeners.
 */
export function markChangelogRevisionsSeen(
   update: Partial<StoredChangelogSeenState>
): StoredChangelogSeenState {
   const current = loadSeenChangelogRevisions();
   const next: StoredChangelogSeenState = {
      user:
         update.user !== undefined
            ? sanitizeRevisionValue(update.user)
            : current.user,
      all:
         update.all !== undefined
            ? sanitizeRevisionValue(update.all)
            : current.all,
   };

   if (
      next.user === current.user &&
      next.all === current.all &&
      (next.user !== null || next.all !== null) &&
      !storageWriteFailed
   ) {
      return current;
   }

   memoryFallback = next;

   if (isBrowser()) {
      try {
         window.localStorage.setItem(
            CHANGELOG_SEEN_STORAGE_KEY,
            JSON.stringify(next)
         );
         storageWriteFailed = false;
      } catch {
         storageWriteFailed = true;
      }

      try {
         window.dispatchEvent(
            new CustomEvent(CHANGELOG_SEEN_UPDATED_EVENT, { detail: next })
         );
      } catch {
         // Ignore event dispatch failures in restricted environments
      }
   }

   return next;
}

/**
 * Clears in-memory and persisted seen-revision state. Intended for tests.
 */
export function resetSeenChangelogRevisions(): void {
   memoryFallback = null;
   storageWriteFailed = false;
   if (isBrowser()) {
      try {
         window.localStorage.removeItem(CHANGELOG_SEEN_STORAGE_KEY);
      } catch {
         // Ignore restricted storage errors
      }
      try {
         window.dispatchEvent(
            new CustomEvent(CHANGELOG_SEEN_UPDATED_EVENT, {
               detail: { ...DEFAULT_SEEN_STATE },
            })
         );
      } catch {
         // Ignore event dispatch failures
      }
   }
}

/**
 * Subscribes to seen-revision updates across same-tab components and other browser tabs.
 */
export function subscribeToSeenChangelogRevisions(
   callback: () => void
): () => void {
   if (!isBrowser()) {
      return () => {};
   }

   const handleCustomEvent = () => {
      callback();
   };

   const handleStorageEvent = (event: StorageEvent) => {
      if (event.key === null || event.key === CHANGELOG_SEEN_STORAGE_KEY) {
         memoryFallback = null;
         callback();
      }
   };

   window.addEventListener(CHANGELOG_SEEN_UPDATED_EVENT, handleCustomEvent);
   window.addEventListener("storage", handleStorageEvent);

   return () => {
      window.removeEventListener(
         CHANGELOG_SEEN_UPDATED_EVENT,
         handleCustomEvent
      );
      window.removeEventListener("storage", handleStorageEvent);
   };
}

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
   CHANGELOG_SEEN_STORAGE_KEY,
   CHANGELOG_SEEN_UPDATED_EVENT,
   getSeenChangelogRevision,
   loadSeenChangelogRevisions,
   markChangelogRevisionsSeen,
   resetSeenChangelogRevisions,
   subscribeToSeenChangelogRevisions,
} from "./changelog-storage";

describe("changelog-storage", () => {
   beforeEach(() => {
      window.localStorage.clear();
      resetSeenChangelogRevisions();
   });

   afterEach(() => {
      vi.restoreAllMocks();
   });

   it("returns null revisions when localStorage is empty", () => {
      expect(loadSeenChangelogRevisions()).toEqual({ user: null, all: null });
      expect(getSeenChangelogRevision("user")).toBeNull();
      expect(getSeenChangelogRevision("all")).toBeNull();
   });

   it("persists user and all revisions independently without clobbering", () => {
      markChangelogRevisionsSeen({ user: "2026-12-06:10:aaaaaaaa" });
      expect(loadSeenChangelogRevisions()).toEqual({
         user: "2026-12-06:10:aaaaaaaa",
         all: null,
      });

      markChangelogRevisionsSeen({
         user: "2026-12-06:10:aaaaaaaa",
         all: "2026-12-06:15:bbbbbbbb",
      });
      expect(loadSeenChangelogRevisions()).toEqual({
         user: "2026-12-06:10:aaaaaaaa",
         all: "2026-12-06:15:bbbbbbbb",
      });

      const raw = window.localStorage.getItem(CHANGELOG_SEEN_STORAGE_KEY);
      expect(raw).toBeTruthy();
      expect(JSON.parse(raw!)).toEqual({
         user: "2026-12-06:10:aaaaaaaa",
         all: "2026-12-06:15:bbbbbbbb",
      });
   });

   it("recovers gracefully from corrupted JSON in localStorage", () => {
      window.localStorage.setItem(
         CHANGELOG_SEEN_STORAGE_KEY,
         "{not-valid-json"
      );

      expect(loadSeenChangelogRevisions()).toEqual({ user: null, all: null });
   });

   it("retains in-memory fallback when localStorage writes throw", () => {
      vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
         throw new Error("QuotaExceededError");
      });

      markChangelogRevisionsSeen({ user: "2026-12-07:12:cccccccc" });

      expect(getSeenChangelogRevision("user")).toBe("2026-12-07:12:cccccccc");
   });

   it("handles restricted localStorage getter without crashing", () => {
      const originalDescriptor = Object.getOwnPropertyDescriptor(
         window,
         "localStorage"
      );
      Object.defineProperty(window, "localStorage", {
         configurable: true,
         get() {
            throw new Error("SecurityError");
         },
      });

      try {
         expect(loadSeenChangelogRevisions()).toEqual({
            user: null,
            all: null,
         });
         expect(() =>
            markChangelogRevisionsSeen({ user: "2026-12-07:12:dddddddd" })
         ).not.toThrow();
      } finally {
         if (originalDescriptor) {
            Object.defineProperty(window, "localStorage", originalDescriptor);
         }
      }
   });

   it("notifies subscribers on same-tab custom events and cross-tab storage events", () => {
      const callback = vi.fn();
      const unsubscribe = subscribeToSeenChangelogRevisions(callback);

      markChangelogRevisionsSeen({ user: "2026-12-07:1:11111111" });
      expect(callback).toHaveBeenCalledTimes(1);

      window.dispatchEvent(new Event(CHANGELOG_SEEN_UPDATED_EVENT));
      expect(callback).toHaveBeenCalledTimes(2);

      window.dispatchEvent(
         new StorageEvent("storage", {
            key: CHANGELOG_SEEN_STORAGE_KEY,
            newValue: JSON.stringify({
               user: "2026-12-07:2:22222222",
               all: null,
            }),
         })
      );
      expect(callback).toHaveBeenCalledTimes(3);

      window.dispatchEvent(
         new StorageEvent("storage", {
            key: "unrelated_key",
            newValue: "foo",
         })
      );
      expect(callback).toHaveBeenCalledTimes(3);

      unsubscribe();
      markChangelogRevisionsSeen({ user: "2026-12-07:3:33333333" });
      expect(callback).toHaveBeenCalledTimes(3);
   });
});

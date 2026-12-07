// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import {
   loadSeenChangelogRevisions,
   resetSeenChangelogRevisions,
} from "@/features/changelog/data/changelog-storage";
import {
   getChangelogRevisions,
   parseChangelogMarkdown,
} from "@/features/changelog/domain/changelog";
import { ChangelogView } from "./changelog-view";

const SAMPLE_GROUPS = parseChangelogMarkdown(`# Changelog

## 2026-12-07

### Unread changelog indicator [user]
Tracks unseen releases locally.

### Internal build note [internal]
Updated bundle tracing config.
`);

describe("ChangelogView", () => {
   beforeEach(() => {
      window.localStorage.clear();
      resetSeenChangelogRevisions();
   });

   afterEach(() => {
      cleanup();
   });

   it("marks only the user revision as seen for non-admin viewers", () => {
      const revisions = getChangelogRevisions(SAMPLE_GROUPS);
      render(
         <ChangelogView
            groups={SAMPLE_GROUPS}
            isAdmin={false}
            revisions={revisions}
         />
      );

      expect(screen.getByText("Unread changelog indicator")).toBeDefined();
      expect(screen.queryByText("Internal build note")).toBeNull();

      expect(loadSeenChangelogRevisions()).toEqual({
         user: revisions.user,
         all: null,
      });
   });

   it("marks both user and all revisions as seen for admin viewers", () => {
      const revisions = getChangelogRevisions(SAMPLE_GROUPS);
      render(
         <ChangelogView
            groups={SAMPLE_GROUPS}
            isAdmin={true}
            revisions={revisions}
         />
      );

      expect(screen.getByText("Unread changelog indicator")).toBeDefined();
      expect(screen.getByText("Internal build note")).toBeDefined();

      expect(loadSeenChangelogRevisions()).toEqual({
         user: revisions.user,
         all: revisions.all,
      });
   });
});

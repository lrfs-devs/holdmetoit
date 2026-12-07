// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

import {
   markChangelogRevisionsSeen,
   resetSeenChangelogRevisions,
} from "@/features/changelog/data/changelog-storage";
import { AppHeader } from "./header";

let currentSearchParams = new URLSearchParams();

vi.mock("@/features/auth/api/auth.actions", () => ({
   loginWithDiscordAction: vi.fn(),
   logoutAction: vi.fn(),
}));

vi.mock("@/features/auth/api/preview-mode.actions", () => ({
   toggleParticipantPreviewAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
   useRouter: () => ({
      refresh: vi.fn(),
      replace: vi.fn(),
   }),
   useSearchParams: () => currentSearchParams,
}));

describe("AppHeader unread changelog indicator", () => {
   beforeEach(() => {
      currentSearchParams = new URLSearchParams();
      window.localStorage.clear();
      resetSeenChangelogRevisions();
   });

   afterEach(() => {
      cleanup();
   });

   it("shows the unread indicator when the user revision has not been seen and clears when marked seen", () => {
      const revisions = {
         user: "2026-12-07:1:11111111",
         all: null,
      };

      render(<AppHeader user={null} changelogRevisions={revisions} />);

      expect(screen.getByTestId("changelog-unread-indicator")).toBeDefined();

      act(() => {
         markChangelogRevisionsSeen({ user: "2026-12-07:1:11111111" });
      });

      expect(screen.queryByTestId("changelog-unread-indicator")).toBeNull();
   });

   it("reappears when a newer changelog revision ships", () => {
      markChangelogRevisionsSeen({ user: "2026-12-06:1:00000000" });

      render(
         <AppHeader
            user={null}
            changelogRevisions={{
               user: "2026-12-07:2:22222222",
               all: null,
            }}
         />
      );

      expect(screen.getByTestId("changelog-unread-indicator")).toBeDefined();
   });

   it("uses admin scope when admin is active and switches to user scope in participant preview", () => {
      markChangelogRevisionsSeen({
         user: "2026-12-06:1:user0000",
         all: "2026-12-06:2:all00000",
      });

      const revisions = {
         user: "2026-12-06:1:user0000",
         all: "2026-12-07:3:all11111",
      };

      const { rerender } = render(
         <AppHeader
            user={{ id: "admin-1", displayName: "Host", role: "ADMIN" }}
            isActualAdmin={true}
            isPreviewActive={false}
            changelogRevisions={revisions}
         />
      );

      // Admin has an unseen internal update
      expect(screen.getByTestId("changelog-unread-indicator")).toBeDefined();

      // Switching to participant preview resolves against the already-seen user revision
      currentSearchParams = new URLSearchParams("as=participant");
      rerender(
         <AppHeader
            user={{ id: "admin-1", displayName: "Host", role: "ADMIN" }}
            isActualAdmin={true}
            isPreviewActive={false}
            changelogRevisions={revisions}
         />
      );

      expect(screen.queryByTestId("changelog-unread-indicator")).toBeNull();
   });
});

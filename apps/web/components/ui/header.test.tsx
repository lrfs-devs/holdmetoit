import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { UserNav } from "./header";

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
   useSearchParams: () => new URLSearchParams(),
}));

describe("UserNav", () => {
   it("renders Discord sign in button when user is null", () => {
      const html = renderToStaticMarkup(createElement(UserNav, { user: null }));
      expect(html).toContain("Sign In with Discord");
      expect(html).not.toContain("Admin Console");
      expect(html).not.toContain("DEV");
      expect(html).not.toContain("enter-preview-button");
   });

   it("renders participant capsule without admin console, preview button, or dev badge", () => {
      const html = renderToStaticMarkup(
         createElement(UserNav, {
            user: {
               id: "u_1",
               displayName: "AliceStudent",
               role: "PARTICIPANT",
            },
         })
      );
      expect(html).toContain("AliceStudent");
      expect(html).not.toContain("Admin Console");
      expect(html).not.toContain("dev-role-badge");
      expect(html).not.toContain("enter-preview-button");
      expect(html).not.toContain("exit-preview-button");
   });

   it("prioritizes platform username in user capsule over displayName", () => {
      const html = renderToStaticMarkup(
         createElement(UserNav, {
            user: {
               id: "u_1",
               displayName: "Alice In Wonderland",
               username: "alice_wonder",
               role: "PARTICIPANT",
            },
         })
      );
      expect(html).toContain("alice_wonder");
      expect(html).not.toContain("Alice In Wonderland");
      expect(html).toContain('title="View profile for alice_wonder"');
   });

   it("renders capsule for ADMIN role without preview button or dev badge", () => {
      const html = renderToStaticMarkup(
         createElement(UserNav, {
            user: {
               id: "u_2",
               displayName: "HostAdmin",
               role: "ADMIN",
            },
         })
      );
      expect(html).toContain("HostAdmin");
      expect(html).not.toContain("Admin Console");
      expect(html).not.toContain("/admin");
      expect(html).not.toContain('data-testid="enter-preview-button"');
      expect(html).not.toContain('data-testid="exit-preview-button"');
      expect(html).not.toContain("Preview as Participant");
      expect(html).not.toContain("dev-role-badge");
   });

   it("renders DEV badge for DEV role without a preview button", () => {
      const html = renderToStaticMarkup(
         createElement(UserNav, {
            user: {
               id: "u_3",
               displayName: "DevArchitect",
               role: "DEV",
            },
         })
      );
      expect(html).toContain("DevArchitect");
      expect(html).not.toContain("Admin Console");
      expect(html).not.toContain("/admin");
      expect(html).not.toContain('data-testid="enter-preview-button"');
      expect(html).toContain('data-testid="dev-role-badge"');
      expect(html).toContain("DEV");
   });

   it("hides DEV badge when isPreviewActive is true", () => {
      const html = renderToStaticMarkup(
         createElement(UserNav, {
            user: {
               id: "u_3",
               displayName: "DevArchitect",
               role: "DEV",
            },
            isPreviewActive: true,
         })
      );
      expect(html).toContain("DevArchitect");
      expect(html).not.toContain("Admin Console");
      expect(html).not.toContain("/admin");
      expect(html).not.toContain('data-testid="dev-role-badge"');
      expect(html).not.toContain('data-testid="exit-preview-button"');
   });

   it("renders user capsule as a link to /profile by default", () => {
      const html = renderToStaticMarkup(
         createElement(UserNav, {
            user: {
               id: "u_1",
               displayName: "AliceStudent",
               role: "PARTICIPANT",
            },
         })
      );
      expect(html).toContain('data-testid="user-profile-link"');
      expect(html).toContain('href="/profile"');
      expect(html).toContain('title="View profile for AliceStudent"');
   });

   it("renders user capsule as a link with custom profileUrl when provided", () => {
      const html = renderToStaticMarkup(
         createElement(UserNav, {
            user: {
               id: "u_1",
               displayName: "AliceStudent",
               role: "PARTICIPANT",
            },
            profileUrl: "/challenge/c-1/participant/p-1",
         })
      );
      expect(html).toContain('data-testid="user-profile-link"');
      expect(html).toContain('href="/challenge/c-1/participant/p-1"');
   });

   it("renders user capsule as a link to /@<platformUsername> when user has username", () => {
      const html = renderToStaticMarkup(
         createElement(UserNav, {
            user: {
               id: "u_1",
               displayName: "Alice Student",
               username: "alice_s",
               role: "PARTICIPANT",
            },
         })
      );
      expect(html).toContain('data-testid="user-profile-link"');
      expect(html).toContain('href="/@alice_s"');
      expect(html).toContain('title="View profile for alice_s"');
   });
});

describe("AppHeader", () => {
   it("renders brand logo and Challenges directory link", async () => {
      const { AppHeader } = await import("./header");
      const html = renderToStaticMarkup(
         createElement(AppHeader, { user: null })
      );
      expect(html).toContain("HoldMeToIt");
      expect(html).toContain("Challenges");
      expect(html).toContain('href="/challenges"');
      expect(html).toContain("Changelog");
      expect(html).toContain('href="/changelog"');
   });

   it("renders the DevBoard link for a DEV role outside preview", async () => {
      const { AppHeader } = await import("./header");
      const html = renderToStaticMarkup(
         createElement(AppHeader, {
            user: { id: "u_3", displayName: "DevArchitect", role: "DEV" },
         })
      );
      expect(html).toContain('data-testid="devboard-nav-link"');
      expect(html).toContain('href="/devboard"');
   });

   it("hides the DevBoard link when preview is active even for a DEV role", async () => {
      const { AppHeader } = await import("./header");
      const html = renderToStaticMarkup(
         createElement(AppHeader, {
            user: { id: "u_3", displayName: "DevArchitect", role: "DEV" },
            isActualAdmin: true,
            isPreviewActive: true,
         })
      );
      expect(html).not.toContain("/devboard");
      expect(html).not.toContain('data-testid="exit-preview-button"');
   });

   it("shows leaderboard and Pokédex nav links by default", async () => {
      const { AppHeader } = await import("./header");
      const html = renderToStaticMarkup(
         createElement(AppHeader, { user: null })
      );

      expect(html).toContain('data-testid="trophy-leaderboard-nav-link"');
      expect(html).toContain('data-testid="pokemon-nav-link"');
   });

   it("hides leaderboard and Pokédex nav links when their flags are off", async () => {
      const { AppHeader } = await import("./header");
      const html = renderToStaticMarkup(
         createElement(AppHeader, {
            user: null,
            showPokemonNav: false,
            showLeaderboardNav: false,
         })
      );

      expect(html).not.toContain('data-testid="trophy-leaderboard-nav-link"');
      expect(html).not.toContain('data-testid="pokemon-nav-link"');
   });

   it("shows the Friends link to signed-in users by default", async () => {
      const { AppHeader } = await import("./header");
      const html = renderToStaticMarkup(
         createElement(AppHeader, {
            user: { id: "u_1", displayName: "Scholar", role: "PARTICIPANT" },
         })
      );

      expect(html).toContain('data-testid="friends-nav-link"');
      expect(html).toContain('href="/friends"');
   });

   it("hides the Friends link when the friends flag is off, even for DEV", async () => {
      const { AppHeader } = await import("./header");
      for (const role of ["PARTICIPANT", "ADMIN", "DEV"]) {
         const html = renderToStaticMarkup(
            createElement(AppHeader, {
               user: { id: "u_1", displayName: "Scholar", role },
               showFriendsNav: false,
            })
         );

         expect(html).not.toContain('data-testid="friends-nav-link"');
         expect(html).not.toContain('href="/friends"');
      }
   });

   it("never shows the Friends link to signed-out visitors", async () => {
      const { AppHeader } = await import("./header");
      const html = renderToStaticMarkup(
         createElement(AppHeader, { user: null, showFriendsNav: true })
      );

      expect(html).not.toContain('data-testid="friends-nav-link"');
   });

   it("omits separate Preferences button from navbar", async () => {
      const { AppHeader } = await import("./header");
      const html = renderToStaticMarkup(
         createElement(AppHeader, { user: null })
      );

      expect(html).not.toContain('data-testid="quick-preferences-button"');
      expect(html).not.toContain('href="/preferences"');
   });

   it("never emits the unread changelog dot during SSR", async () => {
      const { AppHeader } = await import("./header");
      const html = renderToStaticMarkup(
         createElement(AppHeader, {
            user: null,
            changelogRevisions: {
               user: "2026-12-07:1:abcd1234",
               all: null,
            },
         })
      );

      expect(html).toContain('data-testid="changelog-nav-link"');
      expect(html).not.toContain('data-testid="changelog-unread-indicator"');
   });
});

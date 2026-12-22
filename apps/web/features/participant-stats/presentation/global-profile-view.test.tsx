// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { getChallengeSnapshotAction } from "../api/global-profile.actions";
import { GlobalProfileView } from "./global-profile-view";
import type { GlobalUserProfile } from "../domain/global-profile.types";

vi.mock("@/core/auth", () => ({
   auth: vi.fn(),
   signIn: vi.fn(),
   signOut: vi.fn(),
}));

vi.mock("next/link", () => ({
   default: ({
      href,
      children,
      ...rest
   }: {
      href: string;
      children: ReactNode;
   }) => createElement("a", { href, ...rest }, children),
}));

vi.mock("next/image", () => ({
   default: ({
      src,
      alt,
      className,
   }: {
      src: string;
      alt: string;
      className: string;
   }) => createElement("img", { src, alt, className }),
}));

let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
   useRouter: () => ({
      refresh: vi.fn(),
      push: vi.fn(),
      replace: vi.fn(),
   }),
   useSearchParams: () => mockSearchParams,
}));

vi.mock("@/features/friends/presentation/friend-button", () => ({
   FriendButton: () => <span data-testid="friend-button-stub" />,
}));

vi.mock("../api/global-profile.actions", () => ({
   getChallengeSnapshotAction: vi.fn(),
}));

vi.mock("@/features/ypt/presentation/ypt-settings-card", () => ({
   YptSettingsCard: () =>
      createElement(
         "div",
         { "data-testid": "ypt-settings-card" },
         "YPT Settings Card"
      ),
}));

vi.mock("@/features/preferences/presentation/audio-settings-card", () => ({
   AudioSettingsCard: () =>
      createElement(
         "div",
         { "data-testid": "audio-settings-card" },
         "Audio Settings Card"
      ),
}));

describe("GlobalProfileView", () => {
   afterEach(() => {
      cleanup();
   });

   const mockProfile: GlobalUserProfile = {
      user: {
         id: "user_alice",
         displayName: "Alice Scholar",
         username: "alicescholar",
         image: "https://example.com/alice.png",
         role: "PARTICIPANT",
         joinedAt: "2026-02-10T00:00:00.000Z",
         trophyBalance: 2450,
         yptId: "12345678",
      },
      careerStats: {
         lifetimeStudyHours: 85.5,
         lifetimeStudySeconds: 307800,
         lifetimeStudyClock: "85:30:00",
         lifetimeStudyHuman: "85h 30m",
         totalActiveStudyDays: 24,
         currentStreak: 6,
         longestStreak: 14,
         totalChallengesEntered: 3,
         challengesCompleted: 2,
         totalTasksCompleted: 48,
         trophyTotal: 2450,
         trophyRank: "Master Scholar",
         pokedexCount: 19,
      },
      challengeHistory: [
         {
            challengeId: "chal_recent",
            participantId: "part_recent",
            title: "Winter Sprint",
            mode: "DUOS",
            status: "ACTIVE",
            startDate: "2026-10-25T00:00:00.000Z",
            endDate: "2026-11-05T00:00:00.000Z",
            targetHours: 25,
            loggedHours: 12.5,
            trophyDelta: 0,
         },
         {
            challengeId: "chal_older",
            participantId: "part_older",
            title: "Autumn Clash",
            mode: "TEAM_VS_TEAM",
            status: "COMPLETED",
            startDate: "2026-10-01T00:00:00.000Z",
            endDate: "2026-10-08T00:00:00.000Z",
            targetHours: 35,
            loggedHours: 36,
            trophyDelta: 100,
         },
      ],
   };

   it("renders profile header with avatar, platform username, trophy rank, and member since date", () => {
      const html = renderToStaticMarkup(
         <GlobalProfileView
            profile={mockProfile}
            isOwnProfile={false}
            isGlobalLeaderboardEnabled={true}
         />
      );

      expect(html).toContain("alicescholar");
      expect(html).toContain("Master Scholar");
      expect(html).toContain("2450 trophies");
      expect(html).toContain("Member since Feb 2026");
   });

   it("gates trophy rank badge behind global_leaderboard feature flag", () => {
      const htmlDisabled = renderToStaticMarkup(
         <GlobalProfileView
            profile={mockProfile}
            isOwnProfile={false}
            isGlobalLeaderboardEnabled={false}
         />
      );

      expect(htmlDisabled).not.toContain("trophy-rank-badge");
      expect(htmlDisabled).not.toContain("2450 trophies");

      const htmlEnabled = renderToStaticMarkup(
         <GlobalProfileView
            profile={mockProfile}
            isOwnProfile={false}
            isGlobalLeaderboardEnabled={true}
         />
      );

      expect(htmlEnabled).toContain("trophy-rank-badge");
      expect(htmlEnabled).toContain("2450 trophies");
   });

   it("renders pencil icon button only for profile owner", () => {
      const htmlOwner = renderToStaticMarkup(
         <GlobalProfileView profile={mockProfile} isOwnProfile={true} />
      );
      expect(htmlOwner).toContain("edit-username-trigger");

      const htmlNonOwner = renderToStaticMarkup(
         <GlobalProfileView profile={mockProfile} isOwnProfile={false} />
      );
      expect(htmlNonOwner).not.toContain("edit-username-trigger");
   });

   it("renders all 5 core career cards by default and hides Pokédex card when pokemon flag is disabled", () => {
      const html = renderToStaticMarkup(
         <GlobalProfileView profile={mockProfile} />
      );

      expect(html).toContain("Lifetime Study Time");
      expect(html).toContain("85:30:00");
      expect(html).toContain("Active Study Days");
      expect(html).toContain("24 Days");
      expect(html).toContain("Study Streak");
      expect(html).toContain("6 Days");
      expect(html).toContain("Personal longest: 14");
      expect(html).toContain("Challenges Participated");
      expect(html).toContain("3 Entered");
      expect(html).toContain("2 challenges completed");
      expect(html).toContain("Tasks Completed");
      expect(html).toContain("48");
      expect(html).not.toContain('data-testid="pokedex-collection-card"');
      expect(html).not.toContain("Pokédex Collection");
   });

   it("renders Pokédex Collection card when pokemon feature flag is enabled", () => {
      const html = renderToStaticMarkup(
         <GlobalProfileView profile={mockProfile} isPokemonEnabled={true} />
      );

      expect(html).toContain('data-testid="pokedex-collection-card"');
      expect(html).toContain("Pokédex Collection");
      expect(html).toContain("19 Pokémon");
   });

   it("renders the Study Activity heatmap on the Overview tab", () => {
      const html = renderToStaticMarkup(
         <GlobalProfileView
            profile={{
               ...mockProfile,
               studyActivity: [{ date: "2026-12-10", durationSeconds: 14400 }],
            }}
         />
      );

      expect(html).toContain('data-testid="overview-content"');
      expect(html).toContain('data-testid="study-activity-heatmap"');
   });

   it("renders Settings tab for profile owner and omits sync avatar button", () => {
      const html = renderToStaticMarkup(
         <GlobalProfileView profile={mockProfile} isOwnProfile={true} />
      );

      expect(html).not.toContain("Sync Avatar");
      expect(html).toContain("tab-settings");
   });

   it("renders YPT, Audio, and Wrapped Mascot settings cards when Settings tab is active for owner", () => {
      mockSearchParams = new URLSearchParams("tab=settings");
      const html = renderToStaticMarkup(
         <GlobalProfileView profile={mockProfile} isOwnProfile={true} />
      );

      expect(html).toContain('data-testid="settings-content"');
      expect(html).toContain('data-testid="ypt-settings-card"');
      expect(html).toContain('data-testid="audio-settings-card"');
      expect(html).toContain('data-testid="wrapped-mascot-preference-card"');
      mockSearchParams = new URLSearchParams();
   });

   it("omits Settings tab for non-owner viewers", () => {
      const html = renderToStaticMarkup(
         <GlobalProfileView profile={mockProfile} isOwnProfile={false} />
      );

      expect(html).not.toContain("tab-settings");
   });

   it("renders empty state notice when viewer is unauthorized by privacy boundary", () => {
      const html = renderToStaticMarkup(
         <GlobalProfileView profile={mockProfile} isAuthorizedHistory={false} />
      );

      // Only the public surface remains (#145)
      expect(html).toContain("Only friends can see the rest");
      expect(html).toContain("Challenges completed");
      expect(html).not.toContain("Lifetime Career Statistics");
      expect(html).not.toContain("Latest Challenge Participation");
   });

   describe("friends feature flag", () => {
      it("shows the friend button on other profiles and the Friends link on your own", () => {
         const other = renderToStaticMarkup(
            <GlobalProfileView profile={mockProfile} />
         );
         const own = renderToStaticMarkup(
            <GlobalProfileView profile={mockProfile} isOwnProfile />
         );

         expect(other).toContain('data-testid="friend-button-stub"');
         expect(own).toContain('href="/friends"');
      });

      it("hides every friend control when the flag is off", () => {
         const other = renderToStaticMarkup(
            <GlobalProfileView profile={mockProfile} isFriendsEnabled={false} />
         );
         const own = renderToStaticMarkup(
            <GlobalProfileView
               profile={mockProfile}
               isOwnProfile
               isFriendsEnabled={false}
            />
         );

         expect(other).not.toContain('data-testid="friend-button-stub"');
         expect(own).not.toContain('href="/friends"');
      });

      it("flag off: shows the full overview to non-authorized viewers instead of the friends lock", () => {
         const html = renderToStaticMarkup(
            <GlobalProfileView
               profile={mockProfile}
               isAuthorizedHistory={false}
               isFriendsEnabled={false}
            />
         );

         expect(html).not.toContain("Only friends can see the rest");
         expect(html).toContain('data-testid="overview-content"');
         // Core career cards are visible again, as before friends existed.
         expect(html).toContain("Lifetime Study");
      });

      it("flag on: non-authorized viewers still get the friends lock", () => {
         const html = renderToStaticMarkup(
            <GlobalProfileView
               profile={mockProfile}
               isAuthorizedHistory={false}
               isFriendsEnabled
            />
         );

         expect(html).toContain("Only friends can see the rest");
      });
   });

   it("renders Share Profile button in header card", () => {
      const html = renderToStaticMarkup(
         <GlobalProfileView profile={mockProfile} isOwnProfile={false} />
      );

      expect(html).toContain('data-testid="share-profile-button"');
      expect(html).toContain("Share Profile");
   });

   it("defaults to overview tab when no tab or selectedChallengeId is provided", () => {
      const html = renderToStaticMarkup(
         <GlobalProfileView profile={mockProfile} />
      );

      expect(html).toContain('data-testid="overview-content"');
      expect(html).not.toContain('data-testid="history-content"');
   });

   it("opens history tab when selectedChallengeId is provided and does not render back-to-challenge link", () => {
      mockSearchParams = new URLSearchParams("challengeId=chal_recent");
      const html = renderToStaticMarkup(
         <GlobalProfileView
            profile={mockProfile}
            selectedChallengeId="chal_recent"
         />
      );

      expect(html).toContain('data-testid="history-content"');
      expect(html).not.toContain('data-testid="back-to-challenge-link"');
      expect(html).not.toContain("Leaderboard");
   });

   it("does not render back-to-challenge link when tab=history query param is used", () => {
      mockSearchParams = new URLSearchParams("tab=history&view=team");
      const html = renderToStaticMarkup(
         <GlobalProfileView
            profile={mockProfile}
            selectedChallengeId="chal_recent"
         />
      );

      expect(html).toContain('data-testid="history-content"');
      expect(html).not.toContain('data-testid="back-to-challenge-link"');
      mockSearchParams = new URLSearchParams();
   });

   it.each([
      [true, true, true],
      [false, true, false],
      [true, false, false],
   ])(
      "gates direct archive for ownership %s and flag %s",
      (own, enabled, visible) => {
         mockSearchParams = new URLSearchParams("tab=wrapped");
         const html = renderToStaticMarkup(
            <GlobalProfileView
               profile={mockProfile}
               isOwnProfile={own}
               wrappedEnabled={enabled}
            />
         );
         expect(html.includes("Wrapped archive")).toBe(visible);
         expect(html.includes("tab-wrapped")).toBe(visible);
         mockSearchParams = new URLSearchParams();
      }
   );
   it("restores the URL selection and discards another challenge's snapshot error", async () => {
      vi.mocked(getChallengeSnapshotAction).mockResolvedValue({
         success: false,
         message: "Older unavailable",
      });
      const view = (
         <GlobalProfileView
            profile={mockProfile}
            selectedChallengeId="chal_recent"
         />
      );
      mockSearchParams = new URLSearchParams(
         "tab=history&challengeId=chal_older"
      );
      const { rerender } = render(view);
      await screen.findByText("Older unavailable");
      vi.mocked(getChallengeSnapshotAction).mockResolvedValueOnce({
         success: false,
         message: "Still unavailable",
      });
      fireEvent.click(screen.getByRole("button", { name: "Retry snapshot" }));
      await screen.findByText("Still unavailable");
      expect(getChallengeSnapshotAction).toHaveBeenCalledWith(
         mockProfile.user.id,
         "chal_older"
      );
      mockSearchParams = new URLSearchParams(
         "tab=history&challengeId=chal_recent"
      );
      rerender(
         <GlobalProfileView
            profile={mockProfile}
            selectedChallengeId="chal_recent"
         />
      );
      expect(screen.queryByText("Still unavailable")).toBeNull();
      expect(screen.getByText(/Select a challenge above/)).toBeTruthy();
      mockSearchParams = new URLSearchParams();
   });
   it("restores challengeId when switching back to Challenge History after Overview cleans URL params", () => {
      window.history.replaceState(
         null,
         "",
         "/@alicescholar?challengeId=chal_recent&tab=history"
      );

      render(
         <GlobalProfileView
            profile={mockProfile}
            selectedChallengeId="chal_recent"
         />
      );

      fireEvent.click(screen.getByTestId("tab-overview"));
      expect(window.location.search).toBe("");

      fireEvent.click(screen.getByTestId("tab-history"));
      const params = new URLSearchParams(window.location.search);
      expect(params.get("tab")).toBe("history");
      expect(params.get("challengeId")).toBe("chal_recent");
   });

   it("clarifies that private history restricts challenge-specific daily study logs while overview heatmap stays visible", () => {
      mockSearchParams = new URLSearchParams("tab=history");
      const html = renderToStaticMarkup(
         <GlobalProfileView profile={mockProfile} isAuthorizedHistory={false} />
      );

      expect(html).toContain("Private Challenge History");
      expect(html).toContain("challenge-specific daily study logs");
      mockSearchParams = new URLSearchParams();
   });
});

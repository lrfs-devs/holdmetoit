import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ChallengePage, { generateMetadata } from "./page";
import { getChallengeScoreboard } from "@/features/leaderboard/data/leaderboard-data";
import { auth } from "@/core/auth";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { createElement } from "react";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { getActiveChallengeFeedbackForm } from "@/features/platform-feedback/data/platform-feedback.repository";

vi.mock("next/navigation", () => ({
   notFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
   }),
}));

vi.mock("@/features/leaderboard/data/leaderboard-data", () => ({
   getChallengeScoreboard: vi.fn(),
}));

vi.mock("@/core/auth", () => ({
   auth: vi.fn(),
}));

vi.mock("next/headers", () => ({
   cookies: vi.fn(),
}));

vi.mock("@/features/challenges/presentation/challenge-view", () => ({
   ChallengeView: ({
      initialTab,
      isAdmin,
      initialLeaderboardViewMode,
      initialRosterSearch,
      initialRosterTeamFilter,
      initialRosterPage,
      isGlobalLeaderboardEnabled,
      challengeFeedbackForm,
   }: {
      initialTab: string;
      isAdmin: boolean;
      initialLeaderboardViewMode?: string;
      initialRosterSearch?: string;
      initialRosterTeamFilter?: string;
      initialRosterPage?: number;
      isGlobalLeaderboardEnabled?: boolean;
      challengeFeedbackForm?: unknown;
   }) =>
      createElement(
         "div",
         {
            "data-testid": "challenge-view",
            "data-initial-tab": initialTab,
            "data-is-admin": String(isAdmin),
            "data-initial-view-mode": initialLeaderboardViewMode,
            "data-roster-search": initialRosterSearch,
            "data-roster-team": initialRosterTeamFilter,
            "data-roster-page": String(initialRosterPage),
            "data-is-global-leaderboard-enabled": String(
               isGlobalLeaderboardEnabled
            ),
            "data-has-challenge-feedback-form": String(
               Boolean(challengeFeedbackForm)
            ),
         },
         `ChallengeView: tab=${initialTab}, admin=${isAdmin}`
      ),
}));

vi.mock("next/link", () => ({
   default: ({ href, children, ...rest }: any) =>
      createElement("a", { href, ...rest }, children),
}));

vi.mock("@/features/feature-flags/api/server", () => ({
   isFeatureEnabled: vi.fn(),
}));

vi.mock(
   "@/features/platform-feedback/data/platform-feedback.repository",
   () => ({
      getActiveChallengeFeedbackForm: vi.fn(async () => null),
   })
);

const mockScoreboard = {
   id: "chal-1",
   title: "October Sprint",
   heroImageUrl: null,
   eventBannerUrl: null,
   punishmentPfpUrl: null,
   format: "SOLOS",
   status: "ACTIVE",
   startAt: "2026-10-01T00:00:00.000Z",
   endAt: "2026-10-08T00:00:00.000Z",
   daysRemaining: 4,
   totalDays: 7,
   currentDayNumber: 3,
   timeRemainingHuman: "4d",
   teams: [],
   matchHeader: {
      hasMatchup: false,
      teamA: null,
      teamB: null,
      leaderTeamId: null,
      leaderSide: "tie",
      leadMarginSeconds: 0,
      leadMarginClock: "00:00:00",
      leadMarginHuman: "Tied",
      ratioPercentageA: 50,
      ratioPercentageB: 50,
   },
   standings: [],
   currentUser: {
      isLoggedIn: false,
      isEnrolled: false,
      participantId: null,
   },
};

describe("ChallengePage (Server Component)", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(isFeatureEnabled).mockResolvedValue(true);
      vi.mocked(cookies).mockResolvedValue({
         get: vi.fn().mockReturnValue(undefined),
      } as any);
      vi.mocked(auth).mockResolvedValue(null as any);
      vi.mocked(getChallengeScoreboard).mockResolvedValue(
         mockScoreboard as any
      );
   });

   it("passes default 'overview' initialTab when searchParams.tab is omitted", async () => {
      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-initial-tab="overview"');
   });

   it("passes valid public initialTab (e.g. 'leaderboard') for non-admin", async () => {
      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
         searchParams: Promise.resolve({ tab: "leaderboard" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-initial-tab="leaderboard"');
   });

   it("resolves legacy 'about' tab to 'overview'", async () => {
      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
         searchParams: Promise.resolve({ tab: "about" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-initial-tab="overview"');
   });

   it("clamps admin tab 'manage' to 'overview' when user is not an admin", async () => {
      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
         searchParams: Promise.resolve({ tab: "manage" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-initial-tab="overview"');
      expect(html).toContain('data-is-admin="false"');
   });

   it("allows admin tab 'manage' when user is an admin", async () => {
      vi.mocked(auth).mockResolvedValue({
         user: { id: "admin-1", role: "ADMIN" },
      } as any);

      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
         searchParams: Promise.resolve({ tab: "manage" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-initial-tab="manage"');
      expect(html).toContain('data-is-admin="true"');
   });

   it("clamps invalid searchParams.tab to 'overview'", async () => {
      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
         searchParams: Promise.resolve({ tab: "nonexistent-tab" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-initial-tab="overview"');
   });

   it("defaults non-duo challenges to the individual leaderboard view", async () => {
      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-initial-view-mode="individual"');
   });

   it("defaults DUOS challenges to the team leaderboard view", async () => {
      vi.mocked(getChallengeScoreboard).mockResolvedValue({
         ...mockScoreboard,
         format: "DUOS",
      } as any);

      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-initial-view-mode="team"');
   });

   it("lets an explicit view param override the DUOS default", async () => {
      vi.mocked(getChallengeScoreboard).mockResolvedValue({
         ...mockScoreboard,
         format: "DUOS",
      } as any);

      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
         searchParams: Promise.resolve({ view: "individual" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-initial-view-mode="individual"');
   });

   it("loads the active challenge form for an enrolled user without a submission", async () => {
      vi.mocked(auth).mockResolvedValue({
         user: { id: "user-1", role: "PARTICIPANT" },
      } as any);
      vi.mocked(getChallengeScoreboard).mockResolvedValue({
         ...mockScoreboard,
         resultsLockedAt: "2026-10-08T00:00:00.000Z",
         currentUser: {
            ...mockScoreboard.currentUser,
            isEnrolled: true,
            isFeedbackFilled: false,
         },
      } as any);
      vi.mocked(getActiveChallengeFeedbackForm).mockResolvedValue({
         id: "challenge-form",
      } as any);

      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(getActiveChallengeFeedbackForm).toHaveBeenCalledWith({
         userId: "user-1",
         challengeId: "chal-1",
      });
      expect(html).toContain('data-has-challenge-feedback-form="true"');
   });

   it("passes the global leaderboard flag and challenge feedback form through when enabled", async () => {
      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-is-global-leaderboard-enabled="true"');
      expect(html).toContain('data-has-challenge-feedback-form="false"');
   });

   it("passes a disabled global leaderboard flag through to ChallengeView", async () => {
      vi.mocked(isFeatureEnabled).mockResolvedValue(false);

      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-is-global-leaderboard-enabled="false"');
      expect(html).toContain('data-has-challenge-feedback-form="false"');
   });

   it("passes search, team, and page from searchParams to ChallengeView", async () => {
      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
         searchParams: Promise.resolve({
            tab: "manage",
            search: "morgan",
            team: "team-2",
            page: "3",
         }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-roster-search="morgan"');
      expect(html).toContain('data-roster-team="team-2"');
      expect(html).toContain('data-roster-page="3"');
   });

   it("triggers notFound when challenge is not found", async () => {
      vi.mocked(getChallengeScoreboard).mockResolvedValue(null);

      await expect(
         ChallengePage({
            params: Promise.resolve({ id: "chal-missing" }),
         })
      ).rejects.toThrow("NEXT_NOT_FOUND");

      expect(notFound).toHaveBeenCalled();
   });

   it("renders ErrorState when fetching scoreboard fails", async () => {
      vi.mocked(getChallengeScoreboard).mockRejectedValue(
         new Error("DB error")
      );

      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-error" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain("Could not load scoreboard");
   });

   it("keeps ?tab=summary when results are locked", async () => {
      vi.mocked(getChallengeScoreboard).mockResolvedValue({
         ...mockScoreboard,
         resultsLockedAt: "2026-10-08T00:00:00.000Z",
      } as any);

      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
         searchParams: Promise.resolve({ tab: "summary" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-initial-tab="summary"');
   });

   it("clamps ?tab=summary to overview when results are not locked", async () => {
      vi.mocked(getChallengeScoreboard).mockResolvedValue({
         ...mockScoreboard,
         resultsLockedAt: null,
      } as any);

      const pageJsx = await ChallengePage({
         params: Promise.resolve({ id: "chal-1" }),
         searchParams: Promise.resolve({ tab: "summary" }),
      });
      const html = renderToStaticMarkup(pageJsx);

      expect(html).toContain('data-initial-tab="overview"');
   });
});

describe("generateMetadata", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(getChallengeScoreboard).mockResolvedValue(
         mockScoreboard as any
      );
   });

   it("builds title, description and Open Graph text from the challenge", async () => {
      const meta = await generateMetadata({
         params: Promise.resolve({ id: "chal-1" }),
      });

      expect(meta.title).toBe("October Sprint | HoldMeToIt");
      expect(meta.description).toContain("Solo Challenge");
      expect(meta.openGraph).toMatchObject({
         type: "website",
         siteName: "HoldMeToIt",
         title: "October Sprint",
      });
      expect(meta.twitter).toMatchObject({ title: "October Sprint" });
   });

   it("fetches the scoreboard without a user id so logged-out crawlers work", async () => {
      await generateMetadata({ params: Promise.resolve({ id: "chal-1" }) });

      expect(getChallengeScoreboard).toHaveBeenCalledWith("chal-1");
   });

   it("uses the event banner as the embed image when present", async () => {
      vi.mocked(getChallengeScoreboard).mockResolvedValue({
         ...mockScoreboard,
         eventBannerUrl: "https://cdn.example.com/banner.png",
         heroImageUrl: "https://cdn.example.com/hero.png",
      } as any);

      const meta = await generateMetadata({
         params: Promise.resolve({ id: "chal-1" }),
      });

      expect(meta.openGraph).toMatchObject({
         images: [{ url: "https://cdn.example.com/banner.png" }],
      });
      expect(meta.twitter).toMatchObject({
         card: "summary_large_image",
         images: ["https://cdn.example.com/banner.png"],
      });
   });

   it("falls back to the hero image when there is no event banner", async () => {
      vi.mocked(getChallengeScoreboard).mockResolvedValue({
         ...mockScoreboard,
         eventBannerUrl: null,
         heroImageUrl: "https://cdn.example.com/hero.png",
      } as any);

      const meta = await generateMetadata({
         params: Promise.resolve({ id: "chal-1" }),
      });

      expect(meta.openGraph).toMatchObject({
         images: [{ url: "https://cdn.example.com/hero.png" }],
      });
   });

   it("omits images and uses a small Twitter card when no image exists", async () => {
      const meta = await generateMetadata({
         params: Promise.resolve({ id: "chal-1" }),
      });

      expect(meta.openGraph).not.toHaveProperty("images");
      expect(meta.twitter).not.toHaveProperty("images");
      expect(meta.twitter).toMatchObject({ card: "summary" });
   });

   it("returns fallback metadata when the challenge is not found", async () => {
      vi.mocked(getChallengeScoreboard).mockResolvedValue(null);

      const meta = await generateMetadata({
         params: Promise.resolve({ id: "chal-missing" }),
      });

      expect(meta.title).toBe("Challenge Not Found | HoldMeToIt");
      expect(meta.openGraph).toBeUndefined();
   });

   it("returns fallback metadata when the challenge is deleted", async () => {
      vi.mocked(getChallengeScoreboard).mockResolvedValue({
         ...mockScoreboard,
         isDeleted: true,
      } as any);

      const meta = await generateMetadata({
         params: Promise.resolve({ id: "chal-1" }),
      });

      expect(meta.title).toBe("Challenge Not Found | HoldMeToIt");
   });

   it("returns fallback metadata instead of throwing when the fetch fails", async () => {
      vi.mocked(getChallengeScoreboard).mockRejectedValue(new Error("boom"));

      const meta = await generateMetadata({
         params: Promise.resolve({ id: "chal-1" }),
      });

      expect(meta.title).toBe("Challenge Not Found | HoldMeToIt");
   });
});

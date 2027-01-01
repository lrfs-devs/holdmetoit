import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { notFound, redirect } from "next/navigation";
import ScholarProfilePage, { generateMetadata } from "./page";
import { auth } from "@/core/auth";
import * as globalProfileRepo from "@/features/participant-stats/data/global-profile.repository";
import * as privacyDomain from "@/features/participant-stats/domain/profile-privacy";
import * as privacyRepo from "@/features/participant-stats/data/profile-privacy.repository";

vi.mock("next/navigation", () => ({
   notFound: vi.fn(),
   redirect: vi.fn(),
   RedirectType: { replace: "replace", push: "push" },
   useRouter: () => ({
      refresh: vi.fn(),
      push: vi.fn(),
      replace: vi.fn(),
   }),
   useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/core/auth", () => ({
   auth: vi.fn(),
}));

vi.mock("@/features/participant-stats/data/global-profile.repository", () => ({
   getGlobalUserProfile: vi.fn(),
   getChallengeSnapshotForUser: vi.fn(),
}));

vi.mock(
   "@/features/participant-stats/domain/profile-privacy",
   async (importOriginal) => ({
      ...(await importOriginal<typeof privacyDomain>()),
      canViewFullProfileHistory: vi.fn(),
   })
);

vi.mock("@/features/participant-stats/data/profile-privacy.repository", () => ({
   checkAreAcceptedFriends: vi.fn(),
}));

vi.mock("@/features/feature-flags/api/server", () => ({
   isFeatureEnabled: vi.fn().mockResolvedValue(true),
}));

vi.mock(
   "@/features/participant-stats/presentation/global-profile-view",
   () => ({
      GlobalProfileView: (props: any) =>
         createElement(
            "div",
            { "data-testid": "global-profile-view", ...props },
            "Global Profile View"
         ),
   })
);

describe("ScholarProfilePage (/@[userHandle])", () => {
   beforeEach(() => {
      vi.clearAllMocks();
   });

   const mockProfileData = {
      user: {
         id: "usr_cmuv5m72y0000jm04j9wcrpf9",
         displayName: "Speedy Scholar",
         username: "speedy",
         image: "https://example.com/avatar.png",
         role: "PARTICIPANT",
         joinedAt: "2026-03-01T00:00:00.000Z",
         trophyBalance: 800,
         yptId: null,
      },
      careerStats: {
         lifetimeStudyHours: 20,
         lifetimeStudySeconds: 72000,
         lifetimeStudyClock: "20:00:00",
         lifetimeStudyHuman: "20h",
         totalActiveStudyDays: 5,
         currentStreak: 2,
         longestStreak: 3,
         totalChallengesEntered: 1,
         challengesCompleted: 1,
         totalTasksCompleted: 10,
         trophyTotal: 800,
         trophyRank: "Gold Scholar",
         pokedexCount: 4,
      },
      challengeHistory: [
         {
            challengeId: "chal_1",
            participantId: "part_1",
            title: "Sprint 1",
            mode: "SOLOS",
            status: "COMPLETED",
            startDate: "2026-10-01T00:00:00.000Z",
            endDate: "2026-10-08T00:00:00.000Z",
            targetHours: 20,
            loggedHours: 20,
            trophyDelta: 50,
         },
      ],
   };

   describe("generateMetadata", () => {
      it("returns fallback title when handle does not start with @", async () => {
         const metadata = await generateMetadata({
            params: Promise.resolve({ userHandle: "random-page" }),
         });
         expect(metadata.title).toBe("Page Not Found | HoldMeToIt");
      });

      it("returns fallback title when scholar does not exist", async () => {
         vi.mocked(globalProfileRepo.getGlobalUserProfile).mockResolvedValue(
            null
         );

         const metadata = await generateMetadata({
            params: Promise.resolve({ userHandle: "@nonexistent" }),
         });

         expect(metadata.title).toBe("Scholar Not Found | HoldMeToIt");
      });

      it("generates rich OpenGraph, Twitter, and themeColor metadata for valid scholar", async () => {
         vi.mocked(globalProfileRepo.getGlobalUserProfile).mockResolvedValue(
            mockProfileData as any
         );

         const metadata = await generateMetadata({
            params: Promise.resolve({ userHandle: "@speedy" }),
         });

         expect(metadata.title).toBe("@speedy | HoldMeToIt Profile");
         expect(metadata.description).toBe("⚔️ 1 challenge completed");
         expect(metadata.themeColor).toBe("#f59e0b"); // Gold Scholar
         expect(metadata.openGraph?.title).toBe("@speedy | HoldMeToIt Profile");
         expect((metadata.twitter as any)?.card).toBe("summary");
      });
   });

   describe("Page Component", () => {
      it("never sends private data to a non-friend (#145)", async () => {
         vi.mocked(auth).mockResolvedValue({
            user: { id: "usr_viewer", role: "PARTICIPANT" },
         } as any);
         vi.mocked(globalProfileRepo.getGlobalUserProfile).mockResolvedValue(
            mockProfileData as any
         );
         vi.mocked(privacyDomain.canViewFullProfileHistory).mockReturnValue(
            false
         );

         const element = (await ScholarProfilePage({
            params: Promise.resolve({ userHandle: "@speedy" }),
            searchParams: Promise.resolve({ challengeId: "chal_1" }),
         })) as any;

         expect(element.props.profile.challengeHistory).toEqual([]);
         expect(element.props.profile.careerStats.pokedexCount).toBe(0);
         expect(element.props.profile.careerStats.lifetimeStudySeconds).toBe(0);
         expect(element.props.selectedChallengeId).toBeUndefined();
         expect(
            globalProfileRepo.getChallengeSnapshotForUser
         ).not.toHaveBeenCalled();
      });

      describe("friends feature flag (friends_system_v1)", () => {
         async function renderAsNonFriend(friendsEnabled: boolean) {
            const { isFeatureEnabled } =
               await import("@/features/feature-flags/api/server");
            vi.mocked(isFeatureEnabled).mockImplementation(
               async (key: string) =>
                  key === "friends_system_v1" ? friendsEnabled : true
            );
            vi.mocked(auth).mockResolvedValue({
               user: { id: "usr_viewer", role: "PARTICIPANT" },
            } as any);
            vi.mocked(globalProfileRepo.getGlobalUserProfile).mockResolvedValue(
               mockProfileData as any
            );
            vi.mocked(privacyDomain.canViewFullProfileHistory).mockReturnValue(
               false
            );

            return (await ScholarProfilePage({
               params: Promise.resolve({ userHandle: "@speedy" }),
               searchParams: Promise.resolve({}),
            })) as any;
         }

         it("ON: looks up friendship, redacts for non-friends, shows friend controls", async () => {
            const element = await renderAsNonFriend(true);

            expect(privacyRepo.checkAreAcceptedFriends).toHaveBeenCalledWith(
               "usr_viewer",
               mockProfileData.user.id
            );
            expect(element.props.isFriendsEnabled).toBe(true);
            expect(element.props.profile.careerStats.lifetimeStudySeconds).toBe(
               0
            );
         });

         it("OFF: restores the legacy profile (no friendship query, no redaction, no controls)", async () => {
            const element = await renderAsNonFriend(false);

            expect(privacyRepo.checkAreAcceptedFriends).not.toHaveBeenCalled();
            expect(element.props.isFriendsEnabled).toBe(false);
            // Not redacted: otherwise stats would be locked behind a friendship
            // nobody can create while the feature is off.
            expect(element.props.profile).toBe(mockProfileData);
            // The history tab keeps its pre-existing self/admin/host gate.
            expect(element.props.isAuthorizedHistory).toBe(false);
         });

         it("OFF: a stale accepted friendship grants nothing", async () => {
            vi.mocked(privacyRepo.checkAreAcceptedFriends).mockResolvedValue(
               true
            );
            await renderAsNonFriend(false);

            expect(
               privacyDomain.canViewFullProfileHistory
            ).toHaveBeenCalledWith(
               expect.objectContaining({ isAcceptedFriend: false })
            );
         });
      });

      it("calls notFound when handle does not start with @", async () => {
         await ScholarProfilePage({
            params: Promise.resolve({ userHandle: "invalid-route" }),
         });

         expect(notFound).toHaveBeenCalled();
      });

      it("calls notFound when handle is just @ with no username", async () => {
         await ScholarProfilePage({
            params: Promise.resolve({ userHandle: "@" }),
         });

         expect(notFound).toHaveBeenCalled();
      });

      it("redirects unauthenticated visitor to /", async () => {
         vi.mocked(auth).mockResolvedValue(null as any);

         await ScholarProfilePage({
            params: Promise.resolve({ userHandle: "@speedy" }),
         });

         expect(redirect).toHaveBeenCalledWith("/");
      });

      it("calls notFound when scholar does not exist in DB", async () => {
         vi.mocked(auth).mockResolvedValue({
            user: { id: "usr_viewer", role: "PARTICIPANT" },
         } as any);
         vi.mocked(globalProfileRepo.getGlobalUserProfile).mockResolvedValue(
            null
         );

         await ScholarProfilePage({
            params: Promise.resolve({ userHandle: "@ghost" }),
         });

         expect(notFound).toHaveBeenCalled();
      });

      it("redirects CUID handle to platform username canonical URL", async () => {
         vi.mocked(auth).mockResolvedValue({
            user: { id: "usr_viewer", role: "PARTICIPANT" },
         } as any);
         vi.mocked(globalProfileRepo.getGlobalUserProfile).mockResolvedValue(
            mockProfileData as any
         );

         await ScholarProfilePage({
            params: Promise.resolve({
               userHandle: `@${mockProfileData.user.id}`,
            }),
            searchParams: Promise.resolve({ challengeId: "chal_1" }),
         });

         expect(redirect).toHaveBeenCalledWith(
            "/@speedy?challengeId=chal_1",
            "replace"
         );
      });

      it("renders GlobalProfileView with undefined selectedChallengeId by default so Overview opens, while still preloading snapshot", async () => {
         vi.mocked(auth).mockResolvedValue({
            user: { id: "usr_cmuv5m72y0000jm04j9wcrpf9", role: "PARTICIPANT" },
         } as any);
         vi.mocked(globalProfileRepo.getGlobalUserProfile).mockResolvedValue(
            mockProfileData as any
         );
         vi.mocked(privacyDomain.canViewFullProfileHistory).mockReturnValue(
            true
         );
         vi.mocked(privacyRepo.checkAreAcceptedFriends).mockResolvedValue(true);

         const element = (await ScholarProfilePage({
            params: Promise.resolve({ userHandle: "@speedy" }),
         })) as any;

         expect(element).toBeDefined();
         expect(element?.props.profile).toEqual(mockProfileData);
         expect(element?.props.isOwnProfile).toBe(true);
         expect(element?.props.selectedChallengeId).toBeUndefined();
         expect(element?.props.isPokemonEnabled).toBe(true);
         expect(
            globalProfileRepo.getChallengeSnapshotForUser
         ).toHaveBeenCalledWith("usr_cmuv5m72y0000jm04j9wcrpf9", "chal_1", {
            currentUserId: "usr_cmuv5m72y0000jm04j9wcrpf9",
            isAdmin: false,
         });
      });

      it("forwards explicit challengeId query param and pokemon feature flag state", async () => {
         const { isFeatureEnabled } =
            await import("@/features/feature-flags/api/server");
         vi.mocked(isFeatureEnabled)
            .mockResolvedValueOnce(true)
            .mockResolvedValueOnce(false);
         vi.mocked(auth).mockResolvedValue({
            user: { id: "usr_cmuv5m72y0000jm04j9wcrpf9", role: "PARTICIPANT" },
         } as any);
         vi.mocked(globalProfileRepo.getGlobalUserProfile).mockResolvedValue(
            mockProfileData as any
         );
         vi.mocked(privacyDomain.canViewFullProfileHistory).mockReturnValue(
            true
         );
         vi.mocked(privacyRepo.checkAreAcceptedFriends).mockResolvedValue(true);

         const element = (await ScholarProfilePage({
            params: Promise.resolve({ userHandle: "@speedy" }),
            searchParams: Promise.resolve({ challengeId: "chal_1" }),
         })) as any;

         expect(element?.props.selectedChallengeId).toBe("chal_1");
         expect(element?.props.isGlobalLeaderboardEnabled).toBe(true);
         expect(element?.props.isPokemonEnabled).toBe(false);
      });

      it("handles URL-encoded %40 handle cleanly", async () => {
         vi.mocked(auth).mockResolvedValue({
            user: { id: "usr_viewer", role: "PARTICIPANT" },
         } as any);
         vi.mocked(globalProfileRepo.getGlobalUserProfile).mockResolvedValue(
            mockProfileData as any
         );
         vi.mocked(privacyDomain.canViewFullProfileHistory).mockReturnValue(
            true
         );

         const element = await ScholarProfilePage({
            params: Promise.resolve({ userHandle: "%40speedy" }),
         });

         expect(element).toBeDefined();
         expect(globalProfileRepo.getGlobalUserProfile).toHaveBeenCalledWith(
            "speedy"
         );
      });
   });
});

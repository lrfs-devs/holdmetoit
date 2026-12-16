import { describe, expect, it } from "vitest";
import { canViewFullProfileHistory, toPublicProfile } from "./profile-privacy";

describe("canViewFullProfileHistory", () => {
   const targetUserId = "user_scholar_1";

   it("rejects when targetUserId is missing or empty", () => {
      expect(
         canViewFullProfileHistory({
            viewerId: "user_1",
            viewerRole: "PARTICIPANT",
            targetUserId: "",
         })
      ).toBe(false);

      expect(
         canViewFullProfileHistory({
            viewerId: "user_1",
            viewerRole: "ADMIN",
            targetUserId: "   ",
         })
      ).toBe(false);
   });

   it("allows self-access unconditionally", () => {
      expect(
         canViewFullProfileHistory({
            viewerId: targetUserId,
            viewerRole: "PARTICIPANT",
            targetUserId,
            isAcceptedFriend: false,
         })
      ).toBe(true);
   });

   it("allows ADMIN and DEV roles unconditional access", () => {
      expect(
         canViewFullProfileHistory({
            viewerId: "admin_user",
            viewerRole: "ADMIN",
            targetUserId,
            isAcceptedFriend: false,
         })
      ).toBe(true);

      expect(
         canViewFullProfileHistory({
            viewerId: "dev_user",
            viewerRole: "DEV",
            targetUserId,
            isAcceptedFriend: false,
         })
      ).toBe(true);
   });

   it("allows HOST role access", () => {
      expect(
         canViewFullProfileHistory({
            viewerId: "host_user",
            viewerRole: "HOST",
            targetUserId,
            isAcceptedFriend: false,
         })
      ).toBe(true);
   });

   it("allows accepted friends full history access", () => {
      expect(
         canViewFullProfileHistory({
            viewerId: "friend_user",
            viewerRole: "PARTICIPANT",
            targetUserId,
            isAcceptedFriend: true,
         })
      ).toBe(true);
   });

   it("denies access for ordinary unauthenticated spectators", () => {
      expect(
         canViewFullProfileHistory({
            viewerId: null,
            viewerRole: null,
            targetUserId,
            isAcceptedFriend: false,
         })
      ).toBe(false);
   });

   it("denies access for non-friend authenticated participants", () => {
      expect(
         canViewFullProfileHistory({
            viewerId: "stranger_user",
            viewerRole: "PARTICIPANT",
            targetUserId,
            isAcceptedFriend: false,
         })
      ).toBe(false);
   });
});

describe("toPublicProfile (#145)", () => {
   const full = {
      user: { id: "u1", displayName: "A", yptId: "ypt-1", sickModeNote: "flu" },
      careerStats: {
         lifetimeStudySeconds: 100,
         currentStreak: 4,
         pokedexCount: 9,
         challengesCompleted: 2,
         trophyRank: "Gold",
      },
      challengeHistory: [{ challengeId: "c1", loggedHours: 5 }],
      studyActivity: [{ date: "2026-12-01", durationSeconds: 100 }],
   } as unknown as Parameters<typeof toPublicProfile>[0];

   it("removes private data and keeps the public surface", () => {
      const result = toPublicProfile(full);
      expect(result.studyActivity).toEqual([]);
      expect(result.challengeHistory).toEqual([]);
      expect(result.careerStats).toMatchObject({
         lifetimeStudySeconds: 0,
         currentStreak: 0,
         pokedexCount: 0,
         challengesCompleted: 2,
         trophyRank: "Gold",
      });
      expect(result.user.yptId).toBeUndefined();
      expect(result.user.sickModeNote).toBeUndefined();
      expect(full.challengeHistory).toHaveLength(1);
   });

   describe("sick badge", () => {
      const now = new Date("2026-12-16T12:00:00.000Z");
      const withSick = (isSick: boolean | undefined, activatedAt?: string) =>
         ({
            ...full,
            user: {
               ...full.user,
               isSick,
               sickModeActivatedAt: activatedAt ?? null,
            },
         }) as unknown as Parameters<typeof toPublicProfile>[0];

      it("keeps an active badge and still hides the timestamp", () => {
         const result = toPublicProfile(
            withSick(true, "2026-12-14T12:00:00.000Z"),
            now
         );
         expect(result.user.isSick).toBe(true);
         expect(result.user.sickModeActivatedAt).toBeUndefined();
      });

      it("drops a badge past the 7-day auto-expiry even though the flag is stale", () => {
         const result = toPublicProfile(
            withSick(true, "2026-12-08T11:59:00.000Z"),
            now
         );
         expect(result.user.isSick).toBe(false);
         expect(result.user.sickModeActivatedAt).toBeUndefined();
      });

      it("never shows a badge when the user is not sick", () => {
         expect(toPublicProfile(withSick(false), now).user.isSick).toBe(false);
         expect(toPublicProfile(withSick(undefined), now).user.isSick).toBe(
            false
         );
      });
   });
});

import {
   hasAdminPrivileges,
   type UserRoleType,
} from "@/features/auth/domain/auth-roles";
import { isSickModeAutoExpired } from "@/features/participant-status/domain/sick-mode";
import type { GlobalUserProfile } from "./global-profile.types";

export interface ProfilePrivacyParams {
   viewerId?: string | null;
   viewerRole?: UserRoleType | string | null;
   targetUserId: string;
   isAcceptedFriend?: boolean;
}

/**
 * Determines whether a viewer has permission to view a target user's full profile (history,
 * study graph, Pokémon collection and career stats).
 *
 * Full access is allowed if:
 * 1. Viewer is the target user themselves (Self: viewerId === targetUserId)
 * 2. Viewer has administrative or host authority (ADMIN, DEV, or HOST)
 * 3. Viewer and target user are accepted mutual friends (#145)
 */
export function canViewFullProfileHistory({
   viewerId,
   viewerRole,
   targetUserId,
   isAcceptedFriend = false,
}: ProfilePrivacyParams): boolean {
   if (!targetUserId || targetUserId.trim().length === 0) {
      return false;
   }

   // 1. Self check: Users can always view their own full challenge history
   if (viewerId && viewerId === targetUserId) {
      return true;
   }

   // 2. Admin / Host check: Platform admins, developers, and hosts can view all histories
   if (hasAdminPrivileges(viewerRole) || viewerRole === "HOST") {
      return true;
   }

   // 3. Accepted friend check: Mutual friends can view detailed history (#145)
   if (isAcceptedFriend) {
      return true;
   }

   // 4. Default: Spectators and non-friends are denied detailed challenge performance
   return false;
}

/**
 * Strips a profile down to the public surface defined in #145: display name,
 * avatar, trophy rank and challenges completed. Everything else (study time,
 * study graph, streaks, tasks, Pokémon, challenge history) is friends-only.
 *
 * Apply this on the server BEFORE the profile is passed to a Client Component;
 * hiding fields in JSX alone would still ship them in the page payload.
 * Built as an allow-list so that new fields are private unless added here.
 *
 * The sick badge needs its activation time to notice the 7-day auto-expiry, and
 * that time is private. So the expiry is applied here, before the time is
 * dropped: `isSick` in the result is the effective status. (The stored flag can
 * stay true after expiry until the owner's next status fetch clears it.)
 */
export function toPublicProfile(
   profile: GlobalUserProfile,
   now: Date = new Date()
): GlobalUserProfile {
   const { user, careerStats } = profile;
   const isSick =
      user.isSick === true &&
      !isSickModeAutoExpired(
         { isSick: true, activatedAt: user.sickModeActivatedAt },
         now
      );
   return {
      user: {
         id: user.id,
         displayName: user.displayName,
         username: user.username,
         image: user.image,
         role: user.role,
         joinedAt: user.joinedAt,
         trophyBalance: user.trophyBalance,
         isSick,
      },
      careerStats: {
         lifetimeStudyHours: 0,
         lifetimeStudySeconds: 0,
         lifetimeStudyClock: "00:00:00",
         lifetimeStudyHuman: "",
         totalActiveStudyDays: 0,
         currentStreak: 0,
         longestStreak: 0,
         totalChallengesEntered: 0,
         totalTasksCompleted: 0,
         pokedexCount: 0,
         challengesCompleted: careerStats.challengesCompleted,
         trophyTotal: careerStats.trophyTotal,
         trophyRank: careerStats.trophyRank,
         trophyRankDetails: careerStats.trophyRankDetails,
      },
      challengeHistory: [],
      studyActivity: [],
   };
}

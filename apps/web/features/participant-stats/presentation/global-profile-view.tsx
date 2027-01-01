"use client";

import { WrappedArchive } from "@/features/yearly-wrapped/presentation/wrapped-archive";
import { useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
   Clock,
   Calendar,
   Flame,
   Trophy,
   CheckCircle2,
   Sparkles,
   Swords,
   Lock,
   Settings,
   User,
   History,
   Shield,
   Share2,
   Check,
} from "lucide-react";
import { toast } from "sonner";
import { buildUserProfileUrl } from "../domain/profile-url";
import type {
   GlobalUserProfile,
   ParticipatedChallengeItem,
} from "../domain/global-profile.types";
import type { ParticipantStatsViewModel } from "../domain/participant-stats.types";
import { UserAvatar } from "@/components/ui/user-avatar";
import { EditUsernameDialog } from "@/features/auth/presentation/edit-username-dialog";
import { FriendButton } from "@/features/friends/presentation/friend-button";
import { ChallengeSnapshot } from "./challenge-snapshot";
import { StudyActivityHeatmap } from "./study-activity-heatmap";
import { EmptyState } from "@/components/state/empty-state";
import { CockpitSkeleton } from "@/components/state/cockpit-skeleton";
import { YptSettingsCard } from "@/features/ypt/presentation/ypt-settings-card";
import { AudioSettingsCard } from "@/features/preferences/presentation/audio-settings-card";
import { WrappedMascotPreferenceCard } from "@/features/wrapped/presentation/wrapped-mascot-preference-card";
import {
   SickModeSettingsCard,
   SickStatusBadge,
} from "@/features/participant-status/presentation";
import {
   Select,
   SelectContent,
   SelectItem,
   SelectTrigger,
   SelectValue,
} from "@/components/ui/select";
import { getChallengeSnapshotAction } from "../api/global-profile.actions";
import { Button } from "@/components/ui/button";

export interface GlobalProfileViewProps {
   profile: GlobalUserProfile;
   initialChallengeSnapshot?: ParticipantStatsViewModel | null;
   selectedChallengeId?: string;
   isAuthorizedHistory?: boolean;
   wrappedEnabled?: boolean;
   isOwnProfile?: boolean;
   viewerRole?: string | null;
   initialYptId?: string | null;
   isGlobalLeaderboardEnabled?: boolean;
   isPokemonEnabled?: boolean;
   /** `friends_system_v1`. Off = legacy profile: no friend controls, no friends-only lock. */
   isFriendsEnabled?: boolean;
}

export function GlobalProfileView({
   profile,
   initialChallengeSnapshot = null,
   selectedChallengeId,
   isAuthorizedHistory = true,
   wrappedEnabled = false,
   isOwnProfile = false,
   initialYptId,
   isGlobalLeaderboardEnabled = true,
   isPokemonEnabled = false,
   isFriendsEnabled = true,
}: GlobalProfileViewProps) {
   // With the friends flag off the overview is open again, as before friends existed.
   const showFriendsLock = isFriendsEnabled && !isAuthorizedHistory;
   const showFullOverview = isAuthorizedHistory || !isFriendsEnabled;
   const router = useRouter();
   const searchParams = useSearchParams();

   const { user, careerStats, challengeHistory } = profile;
   const [currentUsername, setCurrentUsername] = useState(user.username);
   const [hasCopied, setHasCopied] = useState(false);

   const handleShareProfile = async () => {
      try {
         const canonicalPath = buildUserProfileUrl({
            username: currentUsername,
            id: user.id,
         });
         const origin =
            typeof window !== "undefined" && window.location?.origin
               ? window.location.origin
               : "";
         const shareUrl = `${origin}${canonicalPath}`;

         if (!navigator?.clipboard?.writeText) {
            toast.error("Clipboard is not available in this browser.");
            return;
         }
         await navigator.clipboard.writeText(shareUrl);
         setHasCopied(true);
         toast.success("Profile link copied to clipboard!");
         setTimeout(() => setHasCopied(false), 2000);
      } catch {
         toast.error("Failed to copy profile link.");
      }
   };

   // Next synchronizes useSearchParams with pushState and browser back/forward.
   type Tab = "overview" | "history" | "settings" | "wrapped";
   const tab = searchParams?.get("tab");
   const canReplay = isOwnProfile && wrappedEnabled;
   const activeTab: Tab =
      tab === "wrapped" && canReplay
         ? "wrapped"
         : tab === "settings" && isOwnProfile
           ? "settings"
           : tab === "history" ||
               (!tab &&
                  selectedChallengeId &&
                  searchParams?.get("challengeId") === selectedChallengeId)
             ? "history"
             : "overview";

   // Challenge selection and snapshot state
   const defaultChallengeId =
      selectedChallengeId || challengeHistory[0]?.challengeId || "";

   const requested = searchParams?.get("challengeId");
   const [lastChallenge, setLastChallenge] = useState(defaultChallengeId);
   const currentChallengeId =
      challengeHistory.find((item) => item.challengeId === requested)
         ?.challengeId ?? lastChallenge;
   const [loaded, setLoaded] = useState<{
      userId: string;
      id: string;
      data?: ParticipantStatsViewModel;
      error?: string;
   }>();
   const fromServer = currentChallengeId === defaultChallengeId;
   const match =
      loaded?.userId === user.id && loaded.id === currentChallengeId
         ? loaded
         : undefined;
   const isPending = Boolean(currentChallengeId && !fromServer && !match);
   const currentSnapshot = fromServer ? initialChallengeSnapshot : match?.data;
   const snapshotError = fromServer ? undefined : match?.error;
   useEffect(() => {
      if (activeTab !== "history" || !isAuthorizedHistory || !isPending) return;
      let active = true;
      const key = { userId: user.id, id: currentChallengeId };
      const fallback = "Failed to load challenge snapshot.";
      getChallengeSnapshotAction(user.id, currentChallengeId).then(
         (res) => {
            if (active)
               setLoaded(
                  res.success && res.data
                     ? { ...key, data: res.data }
                     : { ...key, error: res.message || fallback }
               );
         },
         () => {
            if (active) setLoaded({ ...key, error: fallback });
         }
      );
      return () => {
         active = false;
      };
   }, [activeTab, currentChallengeId, isAuthorizedHistory, isPending, user.id]);

   const handleTabChange = (nextTab: Tab) => {
      if (activeTab === "history") setLastChallenge(currentChallengeId);
      if (nextTab === "settings" && !isOwnProfile) return;
      if (nextTab === "wrapped" && !canReplay) return;

      if (typeof window !== "undefined") {
         const url = new URL(window.location.href);
         if (nextTab === "overview") {
            url.searchParams.delete("tab");
            url.searchParams.delete("challengeId");
            url.searchParams.delete("view");
         } else {
            url.searchParams.set("tab", nextTab);
            if (nextTab === "history" && currentChallengeId) {
               url.searchParams.set("challengeId", currentChallengeId);
            } else if (nextTab !== "history") {
               url.searchParams.delete("challengeId");
               url.searchParams.delete("view");
            }
         }
         window.history.pushState(
            null,
            "",
            `${url.pathname}${url.search}${url.hash}`
         );
      }
   };

   const handleChallengeChange = (newChallengeId: string) => {
      if (loaded?.error) setLoaded(undefined);
      setLastChallenge(newChallengeId);
      const url = new URL(window.location.href);
      url.searchParams.set("challengeId", newChallengeId);
      url.searchParams.set("tab", "history");
      window.history.replaceState(null, "", url);
   };

   // Formatted join date
   const joinDateFormatted = new Date(user.joinedAt).toLocaleDateString(
      "en-US",
      {
         month: "short",
         year: "numeric",
         timeZone: "UTC",
      }
   );

   return (
      <div
         className="space-y-8 max-w-6xl mx-auto pb-16 px-4 sm:px-6"
         data-testid="global-profile-view"
      >
         {/* 1. Profile Header Card */}
         <div className="rounded-3xl border border-border-default bg-surface-primary p-6 sm:p-8 shadow-xl">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
               <div className="flex items-center gap-4 sm:gap-5 min-w-0">
                  <div className="relative shrink-0">
                     <UserAvatar
                        src={user.image}
                        name={currentUsername || user.displayName}
                        userId={user.id}
                        size="xl"
                        className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl border-2 border-border-strong shadow-md text-xl"
                     />
                  </div>

                  <div className="min-w-0 space-y-1">
                     <div className="flex items-center gap-2.5 flex-wrap">
                        <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight truncate flex items-center gap-2">
                           <span>{currentUsername || user.displayName}</span>
                           {isOwnProfile && (
                              <EditUsernameDialog
                                 currentUsername={currentUsername}
                                 usernameChangedAt={user.usernameChangedAt}
                                 onUsernameUpdated={(newUsername) => {
                                    setCurrentUsername(newUsername);
                                    router.replace(`/@${newUsername}`);
                                 }}
                              />
                           )}
                        </h1>

                        {/* Sick Status Badge */}
                        <SickStatusBadge
                           isSick={user.isSick}
                           activatedAt={user.sickModeActivatedAt}
                           note={user.sickModeNote}
                           variant="default"
                        />

                        {/* Trophy Rank Badge - Gated behind global_leaderboard feature flag */}
                        {isGlobalLeaderboardEnabled && (
                           <span
                              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border border-brand-1/40 bg-brand-1/15 text-brand-1 shadow-sm"
                              data-testid="trophy-rank-badge"
                           >
                              <Trophy className="h-3.5 w-3.5 fill-current" />
                              <span>{careerStats.trophyRank}</span>
                              <span className="opacity-75 font-normal">
                                 ({careerStats.trophyTotal} trophies)
                              </span>
                           </span>
                        )}
                     </div>

                     <p className="text-xs text-text-tertiary flex items-center gap-1.5 pt-0.5">
                        <Calendar className="h-3.5 w-3.5 text-text-tertiary" />
                        <span>Member since {joinDateFormatted}</span>
                     </p>
                  </div>
               </div>

               {/* Share Profile Action */}
               <div className="flex flex-wrap items-center gap-2 self-stretch sm:self-auto justify-end shrink-0">
                  {isFriendsEnabled &&
                     (isOwnProfile ? (
                        <Button asChild size="sm" variant="secondary">
                           <Link href="/friends">Friends</Link>
                        </Button>
                     ) : (
                        <FriendButton
                           key={user.id}
                           userId={user.id}
                           name={user.displayName}
                        />
                     ))}
                  <Button
                     type="button"
                     variant="secondary"
                     size="sm"
                     onClick={handleShareProfile}
                     className="gap-2 text-xs font-semibold bg-surface-elevated hover:bg-surface-nested border border-border-subtle"
                     data-testid="share-profile-button"
                  >
                     {hasCopied ? (
                        <>
                           <Check className="h-3.5 w-3.5 text-feedback-success" />
                           <span>Copied!</span>
                        </>
                     ) : (
                        <>
                           <Share2 className="h-3.5 w-3.5" />
                           <span>Share Profile</span>
                        </>
                     )}
                  </Button>
               </div>
            </div>
         </div>

         {/* 2. Navigation Tabs */}
         <div className="flex flex-wrap items-center gap-2 border-b border-border-default pb-2">
            <button
               type="button"
               onClick={() => handleTabChange("overview")}
               className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                  activeTab === "overview"
                     ? "bg-surface-elevated text-white border border-border-strong shadow-md"
                     : "text-text-tertiary hover:text-text-secondary hover:bg-surface-nested/50"
               }`}
               data-testid="tab-overview"
            >
               <User className="h-4 w-4" />
               <span>Overview</span>
            </button>

            <button
               type="button"
               onClick={() => handleTabChange("history")}
               className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                  activeTab === "history"
                     ? "bg-surface-elevated text-white border border-border-strong shadow-md"
                     : "text-text-tertiary hover:text-text-secondary hover:bg-surface-nested/50"
               }`}
               data-testid="tab-history"
            >
               <History className="h-4 w-4" />
               <span>Challenge History</span>
               {challengeHistory.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-label font-bold bg-surface-primary text-text-secondary">
                     {challengeHistory.length}
                  </span>
               )}
            </button>

            {canReplay && (
               <button
                  type="button"
                  onClick={() => handleTabChange("wrapped")}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                     activeTab === "wrapped"
                        ? "bg-surface-elevated text-white border border-border-strong shadow-md"
                        : "text-text-tertiary hover:text-text-secondary hover:bg-surface-nested/50"
                  }`}
                  data-testid="tab-wrapped"
               >
                  <Sparkles className="h-4 w-4" />
                  <span>Wrapped</span>
               </button>
            )}
            {isOwnProfile && (
               <button
                  type="button"
                  onClick={() => handleTabChange("settings")}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                     activeTab === "settings"
                        ? "bg-surface-elevated text-white border border-border-strong shadow-md"
                        : "text-text-tertiary hover:text-text-secondary hover:bg-surface-nested/50"
                  }`}
                  data-testid="tab-settings"
               >
                  <Settings className="h-4 w-4" />
                  <span>Settings</span>
               </button>
            )}
         </div>

         {/* 3. TAB CONTENT */}
         {activeTab === "wrapped" && canReplay && (
            <WrappedArchive key={user.id} owner={user.id} />
         )}

         {/* TAB 1: OVERVIEW */}
         {activeTab === "overview" && showFriendsLock && (
            <div className="space-y-4" data-testid="overview-content">
               <p className="text-sm text-text-secondary">
                  Challenges completed:{" "}
                  <strong className="text-white">
                     {careerStats.challengesCompleted}
                  </strong>
               </p>
               <EmptyState
                  title="Only friends can see the rest"
                  description="Study activity, career stats, the Pokémon collection and challenge results are visible to accepted friends and administrators."
               />
            </div>
         )}

         {activeTab === "overview" && showFullOverview && (
            <div className="space-y-8" data-testid="overview-content">
               {/* Global Career Overview Cards */}
               <div className="space-y-3">
                  <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                     <Shield className="h-4 w-4 text-feedback-info" />
                     <span>Lifetime Career Statistics</span>
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                     {/* Lifetime Study Time */}
                     <div className="rounded-2xl border border-border-default bg-surface-primary p-5 space-y-1.5 shadow-md">
                        <span className="text-xs text-text-tertiary flex items-center gap-1.5">
                           <Clock className="h-3.5 w-3.5 text-feedback-info" />
                           Lifetime Study Time
                        </span>
                        <p className="text-xl sm:text-2xl font-extrabold font-sans font-sans-tabular text-white">
                           {careerStats.lifetimeStudyClock}
                        </p>
                        <p className="text-xs text-text-tertiary">
                           {careerStats.lifetimeStudyHuman} logged across all
                           events
                        </p>
                     </div>

                     {/* Active Study Days */}
                     <div className="rounded-2xl border border-border-default bg-surface-primary p-5 space-y-1.5 shadow-md">
                        <span className="text-xs text-text-tertiary flex items-center gap-1.5">
                           <Calendar className="h-3.5 w-3.5 text-feedback-success" />
                           Active Study Days
                        </span>
                        <p className="text-xl sm:text-2xl font-extrabold font-sans font-sans-tabular text-white">
                           {careerStats.totalActiveStudyDays} Days
                        </p>
                        <p className="text-xs text-text-tertiary">
                           Calendar days with dedicated study activity
                        </p>
                     </div>

                     {/* Daily Streaks */}
                     <div className="rounded-2xl border border-border-default bg-surface-primary p-5 space-y-1.5 shadow-md">
                        <span className="text-xs text-text-tertiary flex items-center gap-1.5">
                           <Flame className="h-3.5 w-3.5 text-brand-1" />
                           Study Streak
                        </span>
                        <p className="text-xl sm:text-2xl font-extrabold font-sans font-sans-tabular text-brand-1">
                           {careerStats.currentStreak} Days
                        </p>
                        <p className="text-xs text-text-tertiary">
                           Personal longest: {careerStats.longestStreak}{" "}
                           consecutive days
                        </p>
                     </div>

                     {/* Challenges Entered & Completed */}
                     <div className="rounded-2xl border border-border-default bg-surface-primary p-5 space-y-1.5 shadow-md">
                        <span className="text-xs text-text-tertiary flex items-center gap-1.5">
                           <Swords className="h-3.5 w-3.5 text-accent-text" />
                           Challenges Participated
                        </span>
                        <p className="text-xl sm:text-2xl font-extrabold font-sans font-sans-tabular text-white">
                           {careerStats.totalChallengesEntered} Entered
                        </p>
                        <p className="text-xs text-text-tertiary">
                           {careerStats.challengesCompleted} challenges
                           completed to victory
                        </p>
                     </div>

                     {/* Completed Tasks */}
                     <div className="rounded-2xl border border-border-default bg-surface-primary p-5 space-y-1.5 shadow-md">
                        <span className="text-xs text-text-tertiary flex items-center gap-1.5">
                           <CheckCircle2 className="h-3.5 w-3.5 text-feedback-success" />
                           Tasks Completed
                        </span>
                        <p className="text-xl sm:text-2xl font-extrabold font-sans font-sans-tabular text-white">
                           {careerStats.totalTasksCompleted}
                        </p>
                        <p className="text-xs text-text-tertiary">
                           Daily & weekly commitments finished
                        </p>
                     </div>

                     {/* Pokédex Collection — gated behind pokemon feature flag */}
                     {isPokemonEnabled && (
                        <div
                           className="rounded-2xl border border-border-default bg-surface-primary p-5 space-y-1.5 shadow-md"
                           data-testid="pokedex-collection-card"
                        >
                           <span className="text-xs text-text-tertiary flex items-center gap-1.5">
                              <Sparkles className="h-3.5 w-3.5 text-yellow-400" />
                              Pokédex Collection
                           </span>
                           <p className="text-xl sm:text-2xl font-extrabold font-sans font-sans-tabular text-white">
                              {careerStats.pokedexCount} Pokémon
                           </p>
                           <p className="text-xs text-text-tertiary">
                              Collected through daily study rewards
                           </p>
                        </div>
                     )}
                  </div>
               </div>

               {/* GitHub-Style Daily Study Activity Heatmap */}
               <StudyActivityHeatmap studyActivity={profile.studyActivity} />

               {/* Recent Challenge Spotlight / Call to Action */}
               {challengeHistory.length > 0 ? (
                  <div className="rounded-3xl border border-border-default bg-surface-primary p-6 space-y-4">
                     <div className="flex items-center justify-between">
                        <h3 className="text-sm sm:text-base font-bold text-white">
                           Latest Challenge Participation
                        </h3>
                        <Button
                           variant="outline"
                           size="sm"
                           onClick={() => handleTabChange("history")}
                           className="text-xs rounded-xl"
                        >
                           Browse Full History
                        </Button>
                     </div>

                     <div className="rounded-2xl border border-border-strong bg-surface-elevated p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                           <p className="font-bold text-white text-base">
                              {challengeHistory[0].title}
                           </p>
                           <p className="text-xs text-text-tertiary mt-0.5">
                              {challengeHistory[0].loggedHours}h logged of{" "}
                              {challengeHistory[0].targetHours}h target ·{" "}
                              {challengeHistory[0].status}
                           </p>
                        </div>
                        <Button
                           asChild
                           size="sm"
                           className="rounded-xl shrink-0"
                        >
                           <Link
                              href={`/challenge/${challengeHistory[0].challengeId}`}
                           >
                              Open Challenge Cockpit
                           </Link>
                        </Button>
                     </div>
                  </div>
               ) : (
                  <div className="rounded-3xl border border-border-default bg-surface-primary p-8 text-center space-y-3">
                     <p className="text-sm font-semibold text-white">
                        No Study Challenges Yet
                     </p>
                     <p className="text-xs text-text-tertiary max-w-md mx-auto">
                        This scholar hasn&apos;t enrolled in any study
                        challenges yet. Explore active community challenges to
                        start competing!
                     </p>
                     <Button asChild className="rounded-full">
                        <Link href="/challenges">Explore Challenges</Link>
                     </Button>
                  </div>
               )}
            </div>
         )}

         {/* TAB 2: CHALLENGE HISTORY */}
         {activeTab === "history" && (
            <div className="space-y-6" data-testid="history-content">
               {/* Privacy Boundary Check */}
               {!isAuthorizedHistory ? (
                  <EmptyState
                     title="Private Challenge History"
                     description="Detailed challenge performance, targets, and challenge-specific daily study logs are only visible to accepted friends and administrators."
                  />
               ) : challengeHistory.length === 0 ? (
                  <EmptyState
                     title="No Challenges Joined Yet"
                     description="This scholar has not participated in any HoldMeToIt study challenges yet."
                     action={
                        isOwnProfile ? (
                           <Button asChild className="rounded-full">
                              <Link href="/challenges">Explore Challenges</Link>
                           </Button>
                        ) : undefined
                     }
                  />
               ) : (
                  <div className="space-y-6">
                     {/* Selector Bar */}
                     <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border border-border-default bg-surface-primary">
                        <div className="min-w-0">
                           <label
                              htmlFor="challenge-select"
                              className="text-xs font-semibold text-text-tertiary block"
                           >
                              Select Challenge Event
                           </label>
                           <p className="text-xs text-text-secondary mt-0.5">
                              Browse performance snapshot for any event
                           </p>
                        </div>

                        <div className="w-full sm:w-80 shrink-0">
                           <Select
                              value={currentChallengeId}
                              onValueChange={handleChallengeChange}
                           >
                              <SelectTrigger
                                 id="challenge-select"
                                 className="h-10 rounded-xl bg-surface-elevated border-border-strong text-white text-xs font-semibold"
                                 data-testid="challenge-history-select"
                              >
                                 <SelectValue placeholder="Choose challenge..." />
                              </SelectTrigger>
                              <SelectContent className="bg-surface-primary border-border-default text-white">
                                 {challengeHistory.map((item) => (
                                    <SelectItem
                                       key={item.challengeId}
                                       value={item.challengeId}
                                       className="text-xs hover:bg-surface-elevated cursor-pointer"
                                    >
                                       {item.title} ({item.status})
                                    </SelectItem>
                                 ))}
                              </SelectContent>
                           </Select>
                        </div>
                     </div>

                     {/* Snapshot State Rendering */}
                     {isPending ? (
                        <CockpitSkeleton />
                     ) : snapshotError ? (
                        <div className="rounded-2xl border border-feedback-error/30 bg-feedback-error-bg/30 p-6 text-center text-xs text-feedback-error-text">
                           <p role="alert">{snapshotError}</p>
                           <button
                              type="button"
                              className="mt-2 min-h-11 px-4 font-semibold underline underline-offset-4"
                              onClick={() => setLoaded(undefined)}
                           >
                              Retry snapshot
                           </button>
                        </div>
                     ) : currentSnapshot ? (
                        <ChallengeSnapshot
                           stats={currentSnapshot}
                           showChallengeHeader={true}
                           showCockpitLink={true}
                        />
                     ) : (
                        <div className="rounded-2xl border border-border-default bg-surface-primary p-8 text-center text-xs text-text-tertiary">
                           Select a challenge above to inspect the performance
                           snapshot.
                        </div>
                     )}
                  </div>
               )}
            </div>
         )}

         {/* TAB 3: SETTINGS (Own Profile Only) */}
         {activeTab === "settings" && isOwnProfile && (
            <div className="space-y-6" data-testid="settings-content">
               {/* YPT Integration Card */}
               <YptSettingsCard
                  initialYptId={initialYptId ?? user.yptId ?? null}
               />

               {/* Audio Feedback Settings Card */}
               <AudioSettingsCard />

               {/* Wrapped Mascot Preference Card */}
               <WrappedMascotPreferenceCard />
            </div>
         )}
      </div>
   );
}

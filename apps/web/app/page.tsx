import { myWrappedPromotionEntry } from "@/features/yearly-wrapped/api/access";
import { ChristmasTrim } from "./christmas-trim";
import { cookies, headers } from "next/headers";
import { auth } from "@/core/auth";
import { CSP_NONCE_HEADER } from "@/core/security/csp";
import {
   getEffectiveAdminState,
   PARTICIPANT_PREVIEW_COOKIE,
} from "@/features/auth/domain/preview-mode";
import { HomeCockpitView } from "@/features/study-logs/presentation/home-cockpit-view";
import { getParticipantCockpit } from "@/features/study-logs/data/cockpit-data";
import {
   findLatestAvailableChallenge,
   findLatestCompletedChallengeForWrapped,
} from "@/features/challenges/data/challenge.repository";
import { getChallengeScoreboard } from "@/features/leaderboard/data/leaderboard-data";
import { getUserCategorizedTasks } from "@/features/tasks/data/task.repository";
import {
   COLLAPSED_CATEGORIES_COOKIE,
   ROLLOVER_SNOOZE_COOKIE,
} from "@/features/study-logs/presentation/cockpit/cockpit-tasks-storage";
import { buildUserProfileUrl } from "@/features/participant-stats/domain/profile-url";
import { getEffectiveYptSettings } from "@/features/ypt-settings/data/ypt-settings.repository";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";
import { getActiveChallengeFeedbackForm } from "@/features/platform-feedback/data/platform-feedback.repository";

export const dynamic = "force-dynamic";

interface HomePageProps {
   searchParams?: Promise<{
      challenge?: string;
      as?: string;
      preview?: string;
      role?: string;
   }>;
}

/** Loads the participant cockpit and related dashboard content. */
export default async function HomePage({ searchParams }: HomePageProps) {
   const query = (await searchParams) ?? {};
   const session = await auth();
   const cookieStore = await cookies();
   const previewCookie = cookieStore.get(PARTICIPANT_PREVIEW_COOKIE)?.value;
   const userId = session?.user?.id;
   const scope = userId && userId.trim().length > 0 ? userId.trim() : "guest";
   const rawCollapsedCookie = cookieStore.get(
      COLLAPSED_CATEGORIES_COOKIE
   )?.value;
   let initialCollapsedCategoryIds: string[] = [];
   if (rawCollapsedCookie) {
      try {
         const parsed = JSON.parse(decodeURIComponent(rawCollapsedCookie));
         let list: unknown = [];
         if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            list = parsed[scope] || parsed["all"] || [];
         } else if (Array.isArray(parsed)) {
            list = parsed;
         }
         if (Array.isArray(list)) {
            initialCollapsedCategoryIds = list.filter(
               (k) =>
                  typeof k === "string" &&
                  (k.startsWith("daily:") || k.startsWith("weekly:"))
            );
         }
      } catch {
         initialCollapsedCategoryIds = [];
      }
   }

   const { isAdmin, effectiveRole } = getEffectiveAdminState({
      userRole: session?.user?.role,
      previewCookie,
      searchParamAs: query.as,
   });

   const [
      cockpit,
      fetchedUserTasks,
      fetchedUpcomingChallenge,
      eligibleWrapped,
      isPlatformFormEnabled,
      platformSettings,
      headerStore,
      promotionEntry,
      showChristmasTrim,
   ] = await Promise.all([
      userId
         ? getParticipantCockpit(userId, query.challenge)
         : Promise.resolve(null),
      userId
         ? getUserCategorizedTasks(userId).catch(() => null)
         : Promise.resolve(null),
      findLatestAvailableChallenge().catch(() => null),
      userId
         ? findLatestCompletedChallengeForWrapped(userId).catch(() => null)
         : Promise.resolve(null),
      userId
         ? isFeatureEnabled(FEATURE_FLAG_KEYS.platformForm)
         : Promise.resolve(false),
      getEffectiveYptSettings(),
      headers(),
      userId ? myWrappedPromotionEntry() : null,
      isFeatureEnabled(FEATURE_FLAG_KEYS.christmasHome),
   ]);

   const cspNonce = headerStore.get(CSP_NONCE_HEADER) ?? undefined;

   const userTasks = cockpit?.userTasks ?? fetchedUserTasks;
   const upcomingChallenge =
      !cockpit || cockpit.challengeStatus !== "ACTIVE"
         ? fetchedUpcomingChallenge
         : null;

   let wrappedChallenge = null;
   if (eligibleWrapped && userId) {
      try {
         wrappedChallenge = await getChallengeScoreboard(
            eligibleWrapped.id,
            userId
         );
      } catch {
         wrappedChallenge = null;
      }
   }

   const challengeFeedbackForm =
      wrappedChallenge &&
      !wrappedChallenge.currentUser?.isFeedbackFilled &&
      isPlatformFormEnabled
         ? await getActiveChallengeFeedbackForm({
              userId,
              challengeId: wrappedChallenge.id,
           }).catch(() => null)
         : null;

   const displayName = session?.user?.displayName || session?.user?.name || "";

   const effectiveUser = session?.user
      ? { ...session.user, role: effectiveRole ?? session.user.role }
      : session?.user;

   const profileUrl = buildUserProfileUrl(
      {
         id: session?.user?.id,
         username: session?.user?.username,
      },
      cockpit?.challengeId ? { challengeId: cockpit.challengeId } : undefined
   );

   const utcDateKey = new Date().toISOString().slice(0, 10);
   const rawSnoozeCookie = cookieStore.get(ROLLOVER_SNOOZE_COOKIE)?.value;
   let initialIsRolloverSnoozed = false;
   if (rawSnoozeCookie) {
      try {
         const parsed = JSON.parse(decodeURIComponent(rawSnoozeCookie));
         const validDates = new Set([utcDateKey]);
         if (cockpit?.todayDate) validDates.add(cockpit.todayDate);

         if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            if (parsed[scope] && validDates.has(parsed[scope])) {
               initialIsRolloverSnoozed = true;
            }
         } else if (
            scope === "guest" &&
            typeof parsed === "string" &&
            validDates.has(parsed)
         ) {
            initialIsRolloverSnoozed = true;
         }
      } catch {
         initialIsRolloverSnoozed = false;
      }
   }

   return (
      <div className="min-h-[calc(100vh-4rem)] bg-surface-page text-text-primary">
         {showChristmasTrim && <ChristmasTrim />}
         <main className="w-full">
            <HomeCockpitView
               utcDateKey={utcDateKey}
               promotionEntry={promotionEntry}
               displayName={displayName}
               challengeId={cockpit?.challengeId ?? upcomingChallenge?.id ?? ""}
               todayLoggedSeconds={cockpit?.todayLoggedSeconds ?? 0}
               todayLoggedClock={cockpit?.todayLoggedClock ?? "00:00:00"}
               user={effectiveUser}
               cockpit={cockpit}
               upcomingChallenge={upcomingChallenge}
               wrappedChallenge={wrappedChallenge}
               userTasks={userTasks}
               isAdmin={isAdmin}
               profileUrl={profileUrl}
               initialCollapsedCategoryIds={initialCollapsedCategoryIds}
               initialIsRolloverSnoozed={initialIsRolloverSnoozed}
               cspNonce={cspNonce}
               challengeFeedbackForm={challengeFeedbackForm}
               studyLimits={{
                  maxCountedDailyStudySeconds:
                     platformSettings.maxCountedDailyStudySeconds,
                  maxDailyStudySeconds: platformSettings.maxDailyStudySeconds,
                  coinSecondsPerCoin: platformSettings.coinSecondsPerCoin,
                  minWeeklyTargetSeconds:
                     platformSettings.minWeeklyTargetSeconds,
                  maxWeeklyTargetSeconds:
                     platformSettings.maxWeeklyTargetSeconds,
               }}
            />
         </main>
      </div>
   );
}

import { cookies } from "next/headers";

import { auth } from "@/core/auth";

import {
   getPendingChallengeFeedbackForUser,
   getPendingPlatformFeedbackForUser,
} from "../data/platform-feedback.repository";
import {
   extractDismissedChallengeTargets,
   extractDismissedFeedbackFormIds,
} from "../domain/platform-feedback-cookies";
import { PlatformFeedbackPopup } from "./platform-feedback-popup";

interface PlatformFeedbackGateProps {
   enabled: boolean;
}

/**
 * Server gate for feedback popups (platform feedback first, then pending
 * post-wrapped challenge feedback). Returns before any auth or database work
 * when the platform_form feature flag is disabled.
 */
export async function PlatformFeedbackGate({
   enabled,
}: PlatformFeedbackGateProps) {
   if (!enabled) {
      return null;
   }

   const session = await auth();

   if (!session?.user?.id) {
      return null;
   }

   const cookieStore = await cookies();
   const allCookies = cookieStore.getAll();
   const dismissedFormIds = extractDismissedFeedbackFormIds(allCookies);
   const dismissedChallengeTargets =
      extractDismissedChallengeTargets(allCookies);

   const feedback =
      (await getPendingPlatformFeedbackForUser(session.user.id, {
         excludeFormIds: dismissedFormIds,
      })) ??
      (await getPendingChallengeFeedbackForUser(session.user.id, {
         excludeChallengeDismissals: dismissedChallengeTargets,
      }));

   if (!feedback) {
      return null;
   }

   return (
      <PlatformFeedbackPopup feedback={feedback} userId={session.user.id} />
   );
}

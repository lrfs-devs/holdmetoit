import { cookies } from "next/headers";

import { auth } from "@/core/auth";

import { getPendingPlatformFeedbackForUser } from "../data/platform-feedback.repository";
import { extractDismissedFeedbackFormIds } from "../domain/platform-feedback-cookies";
import { PlatformFeedbackPopup } from "./platform-feedback-popup";

interface PlatformFeedbackGateProps {
   enabled: boolean;
}

/**
 * Server gate for the platform feedback popup. Returns before any auth or
 * database work when the platform_form feature flag is disabled.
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
   const dismissedFormIds = extractDismissedFeedbackFormIds(
      cookieStore.getAll()
   );
   const feedback = await getPendingPlatformFeedbackForUser(session.user.id, {
      excludeFormIds: dismissedFormIds,
   });

   if (!feedback) {
      return null;
   }

   return (
      <PlatformFeedbackPopup feedback={feedback} userId={session.user.id} />
   );
}

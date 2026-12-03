import { Metadata } from "next";

import { AdminConsoleView } from "@/features/admin/presentation/admin-console-view";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Administration Console — HoldMeToIt",
   description:
      "Review and verify member YPT identities, adjust trophy ratings, and monitor operations.",
};

export default async function AdminDashboardPage() {
   const showPlatformFeedback = await isFeatureEnabled(
      FEATURE_FLAG_KEYS.platformForm
   );

   return <AdminConsoleView showPlatformFeedback={showPlatformFeedback} />;
}

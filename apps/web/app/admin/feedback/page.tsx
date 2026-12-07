import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { requireAdminUser } from "@/features/auth/api/require-admin";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";
import { listPlatformFeedbackForAdmin } from "@/features/platform-feedback/data/platform-feedback.repository";
import { AdminFeedbackView } from "@/features/platform-feedback/presentation/admin-feedback-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Platform Feedback — HoldMeToIt Host Admin",
   description:
      "Create platform feedback forms, publish them to participants, and review response analytics.",
};

export default async function AdminPlatformFeedbackPage() {
   const enabled = await isFeatureEnabled(FEATURE_FLAG_KEYS.platformForm);

   if (!enabled) {
      redirect("/admin");
   }

   await requireAdminUser();
   const initialForms = await listPlatformFeedbackForAdmin();

   return <AdminFeedbackView initialForms={initialForms} />;
}

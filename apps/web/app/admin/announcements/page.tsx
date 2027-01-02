import type { Metadata } from "next";

import { requireAdminUser } from "@/features/auth/api/require-admin";
import { getAnnouncementAdminView } from "@/features/announcements/data/announcement.repository";
import { getAnnouncementGuildOptions } from "@/features/announcements/data/discord-guild-options";
import { AnnouncementsPanel } from "@/features/announcements/presentation/announcements-panel";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Challenge Announcements — HoldMeToIt Host Admin",
   description:
      "Edit automated challenge announcement messages, schedule their timing, and monitor Discord delivery.",
};

export default async function AdminAnnouncementsPage() {
   await requireAdminUser();
   const [initialView, guildOptions] = await Promise.all([
      getAnnouncementAdminView(),
      getAnnouncementGuildOptions(),
   ]);

   return (
      <AnnouncementsPanel
         initialView={initialView}
         guildOptions={guildOptions}
      />
   );
}

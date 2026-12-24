import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/core/auth";
import { EmptyState } from "@/components/state/empty-state";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";
import { getFriendsOverviewAction } from "@/features/friends/api/friendship.actions";
import { FriendsView } from "@/features/friends/presentation/friends-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Friends | HoldMeToIt" };

/** Friend inbox and list (#145). Friend-request DMs link here. */
export default async function FriendsPage() {
   // Kill switch (`friends_system_v1`): locked state, no data loading.
   const friendsEnabled = await isFeatureEnabled(FEATURE_FLAG_KEYS.friends);
   if (!friendsEnabled) {
      return (
         <main className="mx-auto max-w-2xl space-y-6 px-4 py-8 sm:px-6">
            <EmptyState
               title="Friends are currently unavailable"
               description="Friend requests and friend lists are temporarily locked. Please check back later."
            />
         </main>
      );
   }

   const session = await auth();
   if (!session?.user?.id) {
      redirect("/");
      return;
   }

   const result = await getFriendsOverviewAction();
   const duelsEnabled = await isFeatureEnabled(FEATURE_FLAG_KEYS.duels);

   return (
      <main className="mx-auto max-w-2xl space-y-6 px-4 py-8 sm:px-6">
         <h1 className="text-2xl font-extrabold text-white">Friends</h1>
         {duelsEnabled ? (
            <Link href="/duels" className="text-sm text-white underline">
               View duel invites
            </Link>
         ) : null}
         <FriendsView
            duelsEnabled={duelsEnabled}
            overview={result.data}
            errorMessage={result.ok ? undefined : result.message}
         />
      </main>
   );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/core/auth";
import { getFriendsOverviewAction } from "@/features/friends/api/friendship.actions";
import { FriendsView } from "@/features/friends/presentation/friends-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Friends | HoldMeToIt" };

/** Friend inbox and list (#145). Friend-request DMs link here. */
export default async function FriendsPage() {
   const session = await auth();
   if (!session?.user?.id) {
      redirect("/");
      return;
   }

   const result = await getFriendsOverviewAction();

   return (
      <main className="mx-auto max-w-2xl space-y-6 px-4 py-8 sm:px-6">
         <h1 className="text-2xl font-extrabold text-white">Friends</h1>
         <FriendsView
            overview={result.data}
            errorMessage={result.ok ? undefined : result.message}
         />
      </main>
   );
}

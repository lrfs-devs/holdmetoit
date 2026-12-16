"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/state/empty-state";
import { ErrorState } from "@/components/state/error-state";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { buildUserProfileUrl } from "@/features/participant-stats/domain/profile-url";
import type { FriendsOverview } from "../api/friendship.actions";
import type { RelationshipState } from "../domain/friendship-state";
import { RelationshipActions } from "./relationship-actions";

const SECTIONS: {
   key: keyof FriendsOverview;
   title: string;
   state: Exclude<RelationshipState["state"], "COOLDOWN">;
   /** Shown when empty; sections without it are hidden when empty. */
   empty?: string;
}[] = [
   { key: "incoming", title: "Friend requests", state: "REQUEST_RECEIVED" },
   {
      key: "friends",
      title: "Your friends",
      state: "FRIENDS",
      empty: "No friends yet. Accept a request, or add someone from their profile.",
   },
   { key: "outgoing", title: "Sent requests", state: "REQUEST_SENT" },
   { key: "blocked", title: "Blocked", state: "BLOCKED_BY_ME" },
];

/** Friends, requests and blocks for the signed-in scholar (#145). */
export function FriendsView({
   overview,
   errorMessage,
}: {
   overview: FriendsOverview;
   errorMessage?: string;
}) {
   const router = useRouter();

   if (errorMessage) {
      return (
         <div className="space-y-4 text-center">
            <ErrorState title="Couldn't load friends" message={errorMessage} />
            <Button type="button" onClick={() => router.refresh()}>
               Try again
            </Button>
         </div>
      );
   }

   if (SECTIONS.every(({ key }) => overview[key].length === 0)) {
      return (
         <EmptyState
            title="No friends yet"
            description="Open a scholar's profile from any challenge leaderboard and choose Add Friend."
            action={
               <Button asChild className="rounded-full">
                  <Link href="/challenges">Explore Challenges</Link>
               </Button>
            }
         />
      );
   }

   return (
      <div className="space-y-8">
         {SECTIONS.map(({ key, title, state, empty }) => {
            const items = overview[key];
            if (items.length === 0 && !empty) return null;
            return (
               <section key={key} className="space-y-3">
                  <h2 className="text-base font-bold text-white">
                     {title} ({items.length})
                  </h2>
                  {items.length === 0 ? (
                     <p className="text-sm text-text-tertiary">{empty}</p>
                  ) : (
                     <ul className="divide-y divide-border-default rounded-2xl border border-border-default bg-surface-primary">
                        {items.map(({ friendshipId, user }) => {
                           const name =
                              user.displayName || user.username || "Scholar";
                           return (
                              <li
                                 key={friendshipId}
                                 className="flex flex-wrap items-center justify-between gap-3 p-4"
                              >
                                 <Link
                                    href={buildUserProfileUrl(user)}
                                    className="flex min-w-0 items-center gap-3"
                                 >
                                    <UserAvatar
                                       src={user.image}
                                       name={name}
                                       userId={user.id}
                                    />
                                    <span className="truncate text-sm font-semibold text-white">
                                       {name}
                                    </span>
                                 </Link>
                                 <RelationshipActions
                                    userId={user.id}
                                    name={name}
                                    relationship={{ state }}
                                    onChanged={() => router.refresh()}
                                 />
                              </li>
                           );
                        })}
                     </ul>
                  )}
               </section>
            );
         })}
      </div>
   );
}

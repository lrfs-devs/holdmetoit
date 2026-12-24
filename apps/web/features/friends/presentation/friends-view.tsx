"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/state/empty-state";
import { ErrorState } from "@/components/state/error-state";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { ChallengeButton } from "@/features/duels/presentation/challenge-button";
import { buildUserProfileUrl } from "@/features/participant-stats/domain/profile-url";
import {
   loadMoreFriendsAction,
   type FriendsListKey,
   type FriendsOverview,
} from "../api/friendship.actions";
import type { FriendshipListItem } from "../data/friendship.repository";
import type { RelationshipState } from "../domain/friendship-state";
import { RelationshipActions } from "./relationship-actions";

const SECTIONS: {
   key: FriendsListKey;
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

interface LoadedMore {
   /** The server snapshot these extra rows were loaded on top of. */
   base: FriendsOverview;
   lists: Partial<
      Record<
         FriendsListKey,
         { items: FriendshipListItem[]; nextCursor: string | null }
      >
   >;
}

/** Friends, requests and blocks for the signed-in scholar (#145). */
export function FriendsView({
   overview,
   errorMessage,
   duelsEnabled = false,
}: {
   overview: FriendsOverview;
   errorMessage?: string;
   duelsEnabled?: boolean;
}) {
   const router = useRouter();
   const [loadedMore, setLoadedMore] = useState<LoadedMore | null>(null);
   const [loadingKey, setLoadingKey] = useState<FriendsListKey | null>(null);
   const [isLoadingMore, startLoadMore] = useTransition();

   // Pages loaded beyond the first belong to one server snapshot. After an
   // action refreshes the page the snapshot changes, and they are dropped.
   const extra = loadedMore?.base === overview ? loadedMore.lists : {};

   const rowsFor = (key: FriendsListKey) => {
      const more = extra[key];
      return {
         items: more
            ? [...overview[key].items, ...more.items]
            : overview[key].items,
         nextCursor: more ? more.nextCursor : overview[key].nextCursor,
      };
   };

   const loadMore = (key: FriendsListKey) => {
      const { nextCursor } = rowsFor(key);
      if (!nextCursor) return;
      setLoadingKey(key);
      startLoadMore(async () => {
         try {
            const result = await loadMoreFriendsAction({
               list: key,
               cursor: nextCursor,
            });
            if (!result.ok) {
               toast.error(result.message);
               return;
            }
            setLoadedMore((current) => {
               const lists = current?.base === overview ? current.lists : {};
               const previous = lists[key]?.items ?? [];
               const known = new Set(
                  [...overview[key].items, ...previous].map(
                     (item) => item.friendshipId
                  )
               );
               return {
                  base: overview,
                  lists: {
                     ...lists,
                     [key]: {
                        // A row can shift between pages if it changed meanwhile.
                        items: [
                           ...previous,
                           ...result.data.items.filter(
                              (item) => !known.has(item.friendshipId)
                           ),
                        ],
                        nextCursor: result.data.nextCursor,
                     },
                  },
               };
            });
         } catch {
            toast.error("We couldn't load more. Please try again.");
         } finally {
            setLoadingKey(null);
         }
      });
   };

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

   if (SECTIONS.every(({ key }) => overview[key].items.length === 0)) {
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
            const { items, nextCursor } = rowsFor(key);
            if (items.length === 0 && !empty) return null;
            return (
               <section key={key} className="space-y-3">
                  <h2 className="text-base font-bold text-white">
                     {title} ({items.length}
                     {nextCursor ? "+" : ""})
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
                                 <div className="flex flex-wrap items-center gap-2">
                                    {duelsEnabled && key === "friends" ? (
                                       <ChallengeButton
                                          userId={user.id}
                                          name={name}
                                       />
                                    ) : null}
                                    <RelationshipActions
                                       userId={user.id}
                                       name={name}
                                       relationship={{ state }}
                                       onChanged={() => router.refresh()}
                                    />
                                 </div>
                              </li>
                           );
                        })}
                     </ul>
                  )}
                  {nextCursor ? (
                     <div className="flex justify-center">
                        <Button
                           type="button"
                           variant="secondary"
                           size="sm"
                           className="min-h-control-sm"
                           disabled={isLoadingMore}
                           onClick={() => loadMore(key)}
                        >
                           {isLoadingMore && loadingKey === key
                              ? "Loading..."
                              : `Show more ${title.toLowerCase()}`}
                        </Button>
                     </div>
                  ) : null}
               </section>
            );
         })}
      </div>
   );
}

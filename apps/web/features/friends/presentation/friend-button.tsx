"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getFriendshipStateAction } from "../api/friendship.actions";
import type { RelationshipState } from "../domain/friendship-state";
import { RelationshipActions } from "./relationship-actions";

type LoadState =
   | { status: "loading" }
   | { status: "error"; message: string }
   | { status: "ready"; relationship: RelationshipState };

const FALLBACK_ERROR = "Couldn't load friend status.";

async function fetchState(userId: string): Promise<LoadState> {
   try {
      const result = await getFriendshipStateAction({ userId });
      return result.ok
         ? { status: "ready", relationship: result.data }
         : { status: "error", message: result.message };
   } catch {
      return { status: "error", message: FALLBACK_ERROR };
   }
}

/** The friend control on another scholar's profile (#145, Law L9). */
export function FriendButton({
   userId,
   name,
}: {
   userId: string;
   name: string;
}) {
   const router = useRouter();
   const [load, setLoad] = useState<LoadState>({ status: "loading" });

   const reload = useCallback(() => fetchState(userId).then(setLoad), [userId]);

   useEffect(() => {
      void reload();
   }, [reload]);

   if (load.status === "loading") {
      return (
         <Skeleton
            className="h-9 w-28 rounded-xl"
            aria-label="Loading friend status"
         />
      );
   }

   if (load.status === "error") {
      return (
         <div role="alert" className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-feedback-error-text">
               {load.message}
            </span>
            <Button
               type="button"
               size="sm"
               variant="secondary"
               onClick={() => {
                  setLoad({ status: "loading" });
                  void reload();
               }}
            >
               Try again
            </Button>
         </div>
      );
   }

   return (
      <RelationshipActions
         userId={userId}
         name={name}
         relationship={load.relationship}
         onChanged={() => {
            void reload();
            // Re-runs the server privacy check for this profile.
            router.refresh();
         }}
      />
   );
}

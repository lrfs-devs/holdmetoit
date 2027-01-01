"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import {
   AlertDialog,
   AlertDialogAction,
   AlertDialogCancel,
   AlertDialogContent,
   AlertDialogDescription,
   AlertDialogFooter,
   AlertDialogHeader,
   AlertDialogTitle,
   AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
   acceptFriendRequestAction,
   blockUserAction,
   cancelFriendRequestAction,
   declineFriendRequestAction,
   removeFriendAction,
   sendFriendRequestAction,
   unblockUserAction,
   type FriendActionResult,
} from "../api/friendship.actions";
import type { RelationshipState } from "../domain/friendship-state";
import type { FriendshipOutcome } from "../domain/friendship.types";

const SUCCESS: Record<FriendshipOutcome, string> = {
   REQUEST_SENT: "Friend request sent",
   REQUEST_RESENT: "Friend request sent",
   AUTO_ACCEPTED: "You're now friends",
   ACCEPTED: "You're now friends",
   DECLINED: "Request declined",
   CANCELLED: "Request cancelled",
   UNFRIENDED: "Friend removed",
   BLOCKED: "User blocked",
   UNBLOCKED: "User unblocked",
   NO_CHANGE: "Nothing to change",
};

type Action = (input: unknown) => Promise<FriendActionResult>;

interface RelationshipActionsProps {
   userId: string;
   name: string;
   relationship: RelationshipState;
   /** Called after every attempt so the caller can reload current state. */
   onChanged: () => void;
}

/** The buttons available for one relationship state (#145). */
export function RelationshipActions({
   userId,
   name,
   relationship,
   onChanged,
}: RelationshipActionsProps) {
   const [isPending, startTransition] = useTransition();

   const run = (action: Action) =>
      startTransition(async () => {
         try {
            const result = await action({ userId });
            if (result.ok) toast.success(SUCCESS[result.outcome]);
            else toast.error(result.message);
         } catch {
            toast.error("We couldn't update your friends. Please try again.");
         }
         onChanged();
      });

   const button = (
      label: string,
      action: Action,
      variant: "default" | "secondary" = "secondary"
   ) => (
      <Button
         type="button"
         size="sm"
         variant={variant}
         className="min-h-control-sm"
         disabled={isPending}
         onClick={() => run(action)}
      >
         {label}
      </Button>
   );

   const confirmButton = (
      label: string,
      title: string,
      description: string,
      action: Action
   ) => (
      <AlertDialog>
         <AlertDialogTrigger asChild>
            <Button
               type="button"
               size="sm"
               variant="ghost"
               className="min-h-control-sm"
               disabled={isPending}
            >
               {label}
            </Button>
         </AlertDialogTrigger>
         <AlertDialogContent>
            <AlertDialogHeader>
               <AlertDialogTitle>{title}</AlertDialogTitle>
               <AlertDialogDescription>{description}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
               <AlertDialogCancel>Keep as is</AlertDialogCancel>
               <AlertDialogAction onClick={() => run(action)}>
                  {label}
               </AlertDialogAction>
            </AlertDialogFooter>
         </AlertDialogContent>
      </AlertDialog>
   );

   const block = () =>
      confirmButton(
         "Block",
         `Block ${name}?`,
         "This ends any friendship or request and stops future requests. They aren't told.",
         blockUserAction
      );

   const content = () => {
      switch (relationship.state) {
         case "SELF":
            return null;
         case "NONE":
            return (
               <>
                  {button("Add Friend", sendFriendRequestAction, "default")}
                  {block()}
               </>
            );
         case "REQUEST_SENT":
            return (
               <>
                  {button("Cancel request", cancelFriendRequestAction)}
                  {block()}
               </>
            );
         case "REQUEST_RECEIVED":
            return (
               <>
                  {button("Accept", acceptFriendRequestAction, "default")}
                  {button("Decline", declineFriendRequestAction)}
                  {block()}
               </>
            );
         case "FRIENDS":
            return (
               <>
                  {confirmButton(
                     "Remove friend",
                     `Remove ${name}?`,
                     "You'll both lose access to each other's private profile details.",
                     removeFriendAction
                  )}
                  {block()}
               </>
            );
         case "BLOCKED_BY_ME":
            return button("Unblock", unblockUserAction);
         case "COOLDOWN":
            return (
               <>
                  <p className="text-xs text-text-tertiary">
                     You can send another request after{" "}
                     {new Date(relationship.availableAt).toLocaleDateString(
                        "en-US",
                        { month: "short", day: "numeric" }
                     )}
                     .
                  </p>
                  {block()}
               </>
            );
      }
   };

   return (
      <div className="flex flex-wrap items-center justify-end gap-2">
         {content()}
      </div>
   );
}

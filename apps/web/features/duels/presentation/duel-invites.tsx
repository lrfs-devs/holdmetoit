"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
   acceptDuelInviteAction,
   cancelDuelInviteAction,
   declineDuelInviteAction,
   type DuelActionResultDto,
   type DuelInvitesOverview,
} from "../api/duel.actions";

type Action = (input: unknown) => Promise<DuelActionResultDto>;

/** Open duel invites, received and sent (#159). */
export function DuelInvites({ invites }: { invites: DuelInvitesOverview }) {
   const router = useRouter();
   const [isPending, startTransition] = useTransition();

   const run = (action: Action, duelId: string, success: string) =>
      startTransition(async () => {
         try {
            const result = await action({ duelId });
            if (!result.ok) toast.error(result.message);
            else {
               toast.success(success);
               if (result.challengeId) {
                  router.push(`/challenge/${result.challengeId}`);
                  return;
               }
            }
         } catch {
            toast.error("We couldn't update your duels. Please try again.");
         }
         router.refresh();
      });

   const button = (
      label: string,
      action: Action,
      duelId: string,
      success: string,
      variant: "default" | "secondary" = "secondary"
   ) => (
      <Button
         type="button"
         size="sm"
         variant={variant}
         className="min-h-control-sm"
         disabled={isPending}
         onClick={() => run(action, duelId, success)}
      >
         {label}
      </Button>
   );

   const sections = [
      { key: "incoming", heading: "Invites for you" },
      { key: "outgoing", heading: "Invites you sent" },
   ] as const;

   return (
      <div className="space-y-8">
         {sections.map(({ key, heading }) => (
            <section key={key} className="space-y-3">
               <h2 className="text-base font-bold text-white">{heading}</h2>
               {invites[key].length === 0 ? (
                  <p className="text-sm text-text-tertiary">None right now.</p>
               ) : (
                  <ul className="divide-y divide-border-default rounded-2xl border border-border-default bg-surface-primary">
                     {invites[key].map((invite) => {
                        const name =
                           invite.user.displayName ||
                           invite.user.username ||
                           "Scholar";
                        return (
                           <li
                              key={invite.duelId}
                              className="flex flex-wrap items-center justify-between gap-3 p-4"
                           >
                              <div className="min-w-0 text-sm">
                                 <p className="font-semibold text-white">
                                    {invite.title || `Duel with ${name}`}
                                 </p>
                                 <p className="text-text-tertiary">
                                    {name}: {invite.durationDays} day(s),{" "}
                                    {Number(
                                       (invite.targetSeconds / 3600).toFixed(2)
                                    )}{" "}
                                    hours each
                                 </p>
                              </div>
                              <div className="flex gap-2">
                                 {key === "incoming" ? (
                                    <>
                                       {button(
                                          "Accept",
                                          acceptDuelInviteAction,
                                          invite.duelId,
                                          "Duel accepted",
                                          "default"
                                       )}
                                       {button(
                                          "Decline",
                                          declineDuelInviteAction,
                                          invite.duelId,
                                          "Invite declined"
                                       )}
                                    </>
                                 ) : (
                                    button(
                                       "Cancel invite",
                                       cancelDuelInviteAction,
                                       invite.duelId,
                                       "Invite cancelled"
                                    )
                                 )}
                              </div>
                           </li>
                        );
                     })}
                  </ul>
               )}
            </section>
         ))}
      </div>
   );
}

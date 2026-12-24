"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
   Dialog,
   DialogContent,
   DialogDescription,
   DialogHeader,
   DialogTitle,
   DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { sendDuelInviteAction } from "../api/duel.actions";
import {
   MAX_DUEL_DAYS,
   MAX_DUEL_TITLE_LENGTH,
   MIN_DUEL_DAYS,
} from "../domain/duel-terms";

/** Opens the invite form for one friend (#159). */
export function ChallengeButton({
   userId,
   name,
}: {
   userId: string;
   name: string;
}) {
   const router = useRouter();
   const [open, setOpen] = useState(false);
   const [title, setTitle] = useState("");
   const [days, setDays] = useState("7");
   const [hours, setHours] = useState("20");
   const [isPending, startTransition] = useTransition();

   const submit = (event: FormEvent) => {
      event.preventDefault();
      startTransition(async () => {
         try {
            const result = await sendDuelInviteAction({
               userId,
               durationDays: Number(days),
               targetSeconds: Math.round(Number(hours) * 3600),
               title: title.trim() || null,
            });
            if (!result.ok) {
               toast.error(result.message);
               return;
            }
            setOpen(false);
            // An invite that crosses one from this friend is accepted at once.
            if (result.challengeId) {
               router.push(`/challenge/${result.challengeId}`);
               return;
            }
            toast.success("Duel invite sent");
            router.push("/duels");
         } catch {
            toast.error("We couldn't send the invite. Please try again.");
         }
      });
   };

   return (
      <Dialog open={open} onOpenChange={setOpen}>
         <DialogTrigger asChild>
            <Button type="button" size="sm" className="min-h-control-sm">
               Challenge
            </Button>
         </DialogTrigger>
         <DialogContent>
            <DialogHeader>
               <DialogTitle>Challenge {name} to a duel</DialogTitle>
               <DialogDescription>
                  You both get the same study target.
               </DialogDescription>
            </DialogHeader>
            <form onSubmit={submit} className="space-y-4">
               <label className="block space-y-1 text-sm">
                  <span>Duel name (optional)</span>
                  <Input
                     value={title}
                     maxLength={MAX_DUEL_TITLE_LENGTH}
                     onChange={(e) => setTitle(e.target.value)}
                  />
               </label>
               <label className="block space-y-1 text-sm">
                  <span>Length in days</span>
                  <Input
                     type="number"
                     required
                     min={MIN_DUEL_DAYS}
                     max={MAX_DUEL_DAYS}
                     value={days}
                     onChange={(e) => setDays(e.target.value)}
                  />
               </label>
               <label className="block space-y-1 text-sm">
                  <span>Target hours each</span>
                  <Input
                     type="number"
                     required
                     min={1}
                     step="any"
                     value={hours}
                     onChange={(e) => setHours(e.target.value)}
                  />
               </label>
               <Button type="submit" className="w-full" disabled={isPending}>
                  {isPending ? "Sending..." : "Send invite"}
               </Button>
            </form>
         </DialogContent>
      </Dialog>
   );
}

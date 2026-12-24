import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/core/auth";
import { EmptyState } from "@/components/state/empty-state";
import { ErrorState } from "@/components/state/error-state";
import { getDuelInvitesAction } from "@/features/duels/api/duel.actions";
import { DuelInvites } from "@/features/duels/presentation/duel-invites";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Duels | HoldMeToIt" };

/** Duel invite inbox (#159). Duel DMs link here. */
export default async function DuelsPage() {
   if (!(await isFeatureEnabled(FEATURE_FLAG_KEYS.duels))) {
      return (
         <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
            <EmptyState
               title="Duels are currently unavailable"
               description="Please check back later."
            />
         </main>
      );
   }

   const session = await auth();
   if (!session?.user?.id) {
      redirect("/");
      return;
   }

   const result = await getDuelInvitesAction();

   return (
      <main className="mx-auto max-w-2xl space-y-6 px-4 py-8 sm:px-6">
         <h1 className="text-2xl font-extrabold text-white">Duels</h1>
         <p className="text-sm text-text-tertiary">
            To start one, choose Challenge on your{" "}
            <Link href="/friends" className="underline">
               Friends page
            </Link>
            .
         </p>
         {result.ok ? (
            <DuelInvites invites={result.data} />
         ) : (
            <ErrorState title="Couldn't load duels" message={result.message} />
         )}
      </main>
   );
}

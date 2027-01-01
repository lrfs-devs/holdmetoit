import { notFound } from "next/navigation";
import { withOwner } from "@/features/yearly-wrapped/api/access";
import { YearlyWrappedLauncher } from "@/features/yearly-wrapped/presentation/yearly-wrapped-launcher";

export const metadata = { robots: { index: false, follow: false } };

export default async function WrappedPreview() {
   const viewer = await withOwner(async (id) => ({ kind: "ready", data: id }));
   if (viewer.kind === "unavailable") notFound();
   return (
      <main className="mx-auto flex min-h-[65vh] max-w-xl flex-col items-center justify-center gap-6 px-5 text-center">
         <h1 className="font-display text-display-md font-bold">
            Your year on HoldMeToIt
         </h1>
         {viewer.kind === "ready" ? (
            <YearlyWrappedLauncher owner={viewer.data} year={2026} />
         ) : (
            <form action="/wrapped/2026">
               <button className="underline">
                  Couldn’t check access. Try again
               </button>
            </form>
         )}
      </main>
   );
}

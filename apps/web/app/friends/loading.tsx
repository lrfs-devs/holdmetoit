import { Skeleton } from "@/components/ui/skeleton";

/** Skeleton for the friends page (Law L9). */
export default function FriendsLoading() {
   return (
      <main
         className="mx-auto max-w-2xl space-y-6 px-4 py-8 sm:px-6"
         aria-busy="true"
         aria-label="Loading friends"
      >
         <Skeleton className="h-8 w-32 rounded-lg" />
         {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-18 w-full rounded-2xl" />
         ))}
      </main>
   );
}

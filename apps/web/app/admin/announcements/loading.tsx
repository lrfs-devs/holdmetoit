import { Skeleton } from "@/components/ui/skeleton";

/** Loading skeleton for the announcements admin console (Law L9). */
export default function AdminAnnouncementsLoading() {
   return (
      <div className="space-y-6">
         <Skeleton className="h-28 w-full rounded-3xl" />
         <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Skeleton className="h-96 w-full rounded-3xl" />
            <div className="space-y-6">
               <Skeleton className="h-40 w-full rounded-3xl" />
               <Skeleton className="h-52 w-full rounded-3xl" />
            </div>
         </div>
         <Skeleton className="h-64 w-full rounded-3xl" />
      </div>
   );
}

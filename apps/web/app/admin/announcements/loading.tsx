import { Skeleton } from "@/components/ui/skeleton";

/** Loading skeleton for the announcements admin console (Law L9). */
export default function AdminAnnouncementsLoading() {
   return (
      <div>
         <div className="border-b border-border-default pb-5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="mt-3 h-8 w-64" />
            <Skeleton className="mt-3 h-4 w-full max-w-lg" />
         </div>
         <div className="mt-5 flex gap-6 border-b border-border-default pb-3">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-16" />
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-5 w-28" />
         </div>
         <div className="mt-5 grid grid-cols-1 overflow-hidden rounded-2xl border border-border-default lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[236px_minmax(0,1fr)_348px]">
            <div className="border-b border-border-default bg-surface-secondary p-4 lg:row-span-2 lg:border-b-0 lg:border-r xl:row-span-1">
               <Skeleton className="h-5 w-20" />
               <div className="mt-3 flex gap-2 lg:grid lg:grid-cols-1">
                  {Array.from({ length: 5 }).map((_, index) => (
                     <Skeleton
                        key={index}
                        className="h-16 w-48 shrink-0 rounded-xl lg:w-full"
                     />
                  ))}
               </div>
            </div>
            <div className="space-y-4 p-6">
               <Skeleton className="h-7 w-48" />
               <Skeleton className="h-4 w-72 max-w-full" />
               <Skeleton className="h-10 w-80 max-w-full rounded-lg" />
               <div className="space-y-2">
                  <Skeleton className="h-4 w-14" />
                  <Skeleton className="h-11 w-full rounded-xl" />
               </div>
               <div className="space-y-2">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-64 w-full rounded-xl" />
               </div>
               <div className="flex items-center justify-between gap-3 border-t border-border-default pt-5">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-10 w-44 rounded-xl" />
               </div>
            </div>
            <div className="border-t border-border-default p-5 lg:col-start-2 lg:row-start-2 xl:col-start-3 xl:row-start-1 xl:border-l xl:border-t-0">
               <Skeleton className="h-5 w-20" />
               <Skeleton className="mt-3 h-64 w-full rounded-xl" />
               <Skeleton className="mt-3 h-11 w-full rounded-xl" />
               <Skeleton className="mt-2 h-4 w-56 max-w-full" />
            </div>
         </div>
      </div>
   );
}

import { SearchResultSkeleton, Skeleton } from "@/components/ui/skeleton";

export default function SearchLoading() {
  return (
    <div className="mx-auto max-w-[1320px] px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-5 w-48" />
        <div className="flex gap-2">
          <Skeleton className="h-9 w-28 rounded-md" />
          <Skeleton className="h-9 w-36 rounded-md" />
        </div>
      </div>

      <div className="mt-6 flex gap-8">
        <aside className="hidden w-64 shrink-0 space-y-6 lg:block" aria-hidden>
          {[4, 3, 5, 3].map((rows, i) => (
            <div key={i} className="space-y-3 border-b border-border-subtle pb-5">
              <Skeleton className="h-4 w-32" />
              {Array.from({ length: rows }).map((_, r) => (
                <Skeleton key={r} className="h-5 w-full" />
              ))}
            </div>
          ))}
        </aside>

        <div className="min-w-0 flex-1 space-y-4" role="status" aria-label="Loading search results">
          {Array.from({ length: 5 }).map((_, i) => (
            <SearchResultSkeleton key={i} />
          ))}
        </div>

        <div className="hidden xl:block xl:flex-1" aria-hidden>
          <Skeleton className="h-[calc(100vh-7rem)] w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

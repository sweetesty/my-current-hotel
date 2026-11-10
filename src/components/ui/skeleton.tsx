import { cn } from "@/lib/utils";

/**
 * Skeletons mirror the geometry of the content they replace. Matching the final
 * dimensions is the whole point — a skeleton of the wrong size trades a spinner
 * for a layout shift, which is worse.
 */
export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("skeleton rounded-md", className)} aria-hidden {...props} />;
}

export function SkeletonText({
  lines = 3,
  className,
  lastLineWidth = "60%",
}: {
  lines?: number;
  className?: string;
  lastLineWidth?: string;
}) {
  return (
    <div className={cn("space-y-2", className)} aria-hidden>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton
          key={i}
          className="h-3.5"
          style={i === lines - 1 ? { width: lastLineWidth } : undefined}
        />
      ))}
    </div>
  );
}

/** Matches <PropertyCard> exactly: 4:3 image, two text rows, price row. */
export function PropertyCardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("space-y-3", className)} aria-hidden>
      <Skeleton className="aspect-[4/3] w-full rounded-xl" />
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-3">
          <Skeleton className="h-4 w-3/5" />
          <Skeleton className="h-4 w-10" />
        </div>
        <Skeleton className="h-3.5 w-2/5" />
        <Skeleton className="h-3.5 w-1/3" />
        <Skeleton className="mt-3 h-4 w-28" />
      </div>
    </div>
  );
}

export function PropertyCardSkeletonGrid({ count = 8 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-1 gap-x-5 gap-y-8 xs:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
      role="status"
      aria-label="Loading properties"
    >
      {Array.from({ length: count }).map((_, i) => (
        <PropertyCardSkeleton key={i} />
      ))}
    </div>
  );
}

/** Horizontal result row used on the search page at lg and above. */
export function SearchResultSkeleton() {
  return (
    <div className="flex gap-4 rounded-xl border border-border-subtle bg-surface p-3" aria-hidden>
      <Skeleton className="h-44 w-60 shrink-0 rounded-lg" />
      <div className="flex-1 space-y-2.5 py-1">
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-3.5 w-1/3" />
        <Skeleton className="h-3.5 w-2/5" />
        <div className="flex gap-2 pt-2">
          <Skeleton className="h-6 w-20 rounded-full" />
          <Skeleton className="h-6 w-24 rounded-full" />
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
      </div>
      <div className="flex w-36 flex-col items-end justify-between py-1">
        <Skeleton className="h-8 w-16 rounded-md" />
        <div className="w-full space-y-2">
          <Skeleton className="ml-auto h-6 w-24" />
          <Skeleton className="ml-auto h-3 w-16" />
        </div>
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border-subtle" role="status" aria-label="Loading">
      <div className="flex gap-4 border-b border-border-subtle bg-bg-subtle px-4 py-3">
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={i} className="h-3.5 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 border-b border-border-subtle px-4 py-4 last:border-0">
          {Array.from({ length: cols }).map((_, c) => (
            <Skeleton key={c} className={cn("h-4 flex-1", c === 0 && "max-w-40")} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function StatTileSkeleton() {
  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-5" aria-hidden>
      <Skeleton className="h-3.5 w-24" />
      <Skeleton className="mt-3 h-8 w-32" />
      <Skeleton className="mt-3 h-3 w-20" />
    </div>
  );
}

export function ChartSkeleton({ height = 260 }: { height?: number }) {
  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-5" aria-hidden>
      <Skeleton className="h-4 w-36" />
      <Skeleton className="mt-5 w-full rounded-lg" style={{ height }} />
    </div>
  );
}

export function ListingDetailSkeleton() {
  return (
    <div className="space-y-6" aria-hidden>
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-4 w-1/3" />
      {/*
        Mirrors the real gallery: ONE capped-height image with a thumbnail
        strip underneath.

        It used to be a 4-column mosaic, matching a gallery that no longer
        exists — so the page visibly rearranged itself the moment content
        arrived. A skeleton that predicts the wrong layout is worse than none,
        because it promises a shape and then breaks the promise.

        Same height steps as the gallery, so nothing jumps when the real
        content arrives. Kept literally identical to the classes in
        gallery.tsx — a skeleton with its own sizing is one that drifts.
      */}
      <Skeleton className="h-64 w-full rounded-xl sm:h-80 md:h-96 lg:h-[28rem]" />
      <div className="flex gap-2 overflow-hidden">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="aspect-[4/3] h-16 shrink-0 rounded-lg" />
        ))}
      </div>
      <div className="grid gap-10 lg:grid-cols-[1fr_380px]">
        <SkeletonText lines={8} />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  );
}

import {
  ChartSkeleton, PropertyCardSkeleton, Skeleton, SkeletonText,
  StatTileSkeleton, TableSkeleton,
} from "./skeleton";

/**
 * Page-level skeletons.
 *
 * Each one mirrors the geometry of the page it stands in for — same column
 * widths, same card heights, same number of rows. That is the whole point: a
 * skeleton of the wrong shape trades a spinner for a layout shift, which is
 * worse than either.
 *
 * All are `aria-hidden` with a single live region announcing "Loading", so a
 * screen reader hears one message rather than forty empty boxes.
 */

function ShellFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg-subtle">
      <div className="sticky top-0 z-40 border-b border-border-subtle bg-surface">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-3 px-4 sm:px-6">
          <Skeleton className="size-7 rounded-md" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="ml-auto size-9 rounded-full" />
        </div>
      </div>

      <div className="mx-auto flex max-w-[1400px] gap-8 px-4 py-6 sm:px-6">
        <aside className="hidden w-60 shrink-0 space-y-6 lg:block" aria-hidden>
          {[5, 3, 3].map((rows, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="mb-2 h-3 w-24" />
              {Array.from({ length: rows }).map((_, r) => (
                <Skeleton key={r} className="h-9 w-full rounded-md" />
              ))}
            </div>
          ))}
        </aside>

        <main className="min-w-0 flex-1 pb-16">{children}</main>
      </div>
    </div>
  );
}

function PageHeading() {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4" aria-hidden>
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-72" />
      </div>
      <div className="flex gap-2">
        <Skeleton className="h-11 w-32 rounded-md" />
        <Skeleton className="h-11 w-28 rounded-md" />
      </div>
    </div>
  );
}

function Status({ label }: { label: string }) {
  return (
    <p role="status" aria-live="polite" className="sr-only">
      {label}
    </p>
  );
}

/* --------------------------------------------------------------- shells */

/** Overview pages: KPI row, two charts, two list cards. */
export function DashboardOverviewSkeleton({ label = "Loading dashboard" }: { label?: string }) {
  return (
    <ShellFrame>
      <Status label={label} />
      <PageHeading />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden>
        {Array.from({ length: 4 }).map((_, i) => (
          <StatTileSkeleton key={i} />
        ))}
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-3" aria-hidden>
        <div className="lg:col-span-2">
          <ChartSkeleton height={280} />
        </div>
        <ChartSkeleton height={280} />
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-2" aria-hidden>
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-border-subtle bg-surface p-5">
            <Skeleton className="mb-4 h-4 w-36" />
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, r) => (
                <div key={r} className="flex items-center gap-3">
                  <Skeleton className="size-10 shrink-0 rounded-md" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-3.5 w-2/3" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                  <Skeleton className="h-6 w-16 rounded-full" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </ShellFrame>
  );
}

/** Table-driven pages: reservations, users, payouts, transactions. */
export function DashboardTableSkeleton({
  label = "Loading",
  tabs = 4,
  rows = 8,
  cols = 5,
}: {
  label?: string;
  tabs?: number;
  rows?: number;
  cols?: number;
}) {
  return (
    <ShellFrame>
      <Status label={label} />
      <PageHeading />

      {tabs > 0 && (
        <div className="mb-6 flex gap-2 border-b border-border pb-3" aria-hidden>
          {Array.from({ length: tabs }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-28 rounded-md" />
          ))}
        </div>
      )}

      <div aria-hidden>
        <TableSkeleton rows={rows} cols={cols} />
      </div>
    </ShellFrame>
  );
}

/** List-of-cards pages: trips, listings, reviews. */
export function DashboardListSkeleton({
  label = "Loading",
  count = 4,
}: {
  label?: string;
  count?: number;
}) {
  return (
    <ShellFrame>
      <Status label={label} />
      <PageHeading />

      <div className="mb-6 flex gap-2 border-b border-border pb-3" aria-hidden>
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-28 rounded-md" />
        ))}
      </div>

      <ul className="space-y-4" aria-hidden>
        {Array.from({ length: count }).map((_, i) => (
          <li
            key={i}
            className="flex flex-col gap-4 rounded-xl border border-border-subtle bg-surface p-4 sm:flex-row"
          >
            <Skeleton className="aspect-[4/3] w-full shrink-0 rounded-lg sm:aspect-auto sm:h-36 sm:w-52" />
            <div className="flex-1 space-y-2.5 py-1">
              <Skeleton className="h-5 w-24 rounded-full" />
              <Skeleton className="h-5 w-3/5" />
              <Skeleton className="h-3.5 w-2/5" />
              <div className="flex flex-wrap gap-4 pt-2">
                {Array.from({ length: 4 }).map((_, c) => (
                  <div key={c} className="space-y-1.5">
                    <Skeleton className="h-3 w-14" />
                    <Skeleton className="h-3.5 w-20" />
                  </div>
                ))}
              </div>
              <div className="flex gap-2 pt-2">
                <Skeleton className="h-9 w-28 rounded-md" />
                <Skeleton className="h-9 w-32 rounded-md" />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </ShellFrame>
  );
}

/** Split-pane inbox. */
export function InboxSkeleton() {
  return (
    <ShellFrame>
      <Status label="Loading messages" />
      <PageHeading />

      <div
        className="grid h-[calc(100dvh-13rem)] min-h-[520px] overflow-hidden rounded-xl border border-border bg-surface lg:grid-cols-[340px_1fr]"
        aria-hidden
      >
        <div className="flex flex-col border-border-subtle lg:border-r">
          <div className="space-y-3 border-b border-border-subtle p-3">
            <Skeleton className="h-11 w-full rounded-md" />
            <div className="flex gap-1.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-7 w-16 rounded-full" />
              ))}
            </div>
          </div>
          <div className="divide-y divide-border-subtle">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex gap-3 p-3">
                <Skeleton className="size-10 shrink-0 rounded-full" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3.5 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="h-3 w-full" />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="hidden flex-col lg:flex">
          <div className="flex items-center gap-3 border-b border-border-subtle p-4">
            <Skeleton className="size-10 rounded-full" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-28" />
            </div>
          </div>
          <div className="flex-1 space-y-4 p-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={i % 2 ? "flex justify-end" : "flex"}>
                <Skeleton
                  className="h-14 rounded-2xl"
                  style={{ width: `${45 + ((i * 13) % 30)}%` }}
                />
              </div>
            ))}
          </div>
          <div className="border-t border-border-subtle p-4">
            <Skeleton className="h-16 w-full rounded-md" />
          </div>
        </div>
      </div>
    </ShellFrame>
  );
}

/* ------------------------------------------------------- public pages */

/** Listing detail: gallery mosaic, content column, sticky booking card. */
export function ListingSkeleton() {
  return (
    <div className="mx-auto max-w-[1320px] px-4 pt-6 sm:px-6">
      <Status label="Loading listing" />

      <div className="space-y-3" aria-hidden>
        <Skeleton className="h-3.5 w-64" />
        <Skeleton className="h-9 w-3/4 max-w-2xl" />
        <Skeleton className="h-4 w-80" />
      </div>

      <div className="mt-5 grid gap-2 lg:grid-cols-4 lg:grid-rows-2" aria-hidden>
        <Skeleton className="col-span-2 row-span-2 aspect-square rounded-l-xl" />
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="hidden aspect-square lg:block" />
        ))}
      </div>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_380px] lg:gap-12">
        <div className="min-w-0 space-y-8" aria-hidden>
          <div className="space-y-3 border-b border-border-subtle pb-6">
            <Skeleton className="h-6 w-72" />
            <Skeleton className="h-4 w-96 max-w-full" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="size-9 shrink-0 rounded-lg" />
                <Skeleton className="h-4 w-36" />
              </div>
            ))}
          </div>
          <SkeletonText lines={7} />
          <SkeletonText lines={5} lastLineWidth="45%" />
        </div>

        <div aria-hidden>
          <Skeleton className="h-[420px] rounded-xl" />
        </div>
      </div>
    </div>
  );
}

/** Checkout: two-step form plus sticky order summary. */
export function CheckoutSkeleton() {
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-8 sm:px-6">
      <Status label="Loading checkout" />

      <div className="mb-8 space-y-3" aria-hidden>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72" />
        <Skeleton className="h-2 w-full rounded-full" />
      </div>

      <div className="grid gap-8 lg:grid-cols-[1fr_380px]" aria-hidden>
        <div className="space-y-6">
          {[5, 3].map((fields, i) => (
            <div key={i} className="rounded-xl border border-border-subtle bg-surface p-5">
              <Skeleton className="mb-5 h-6 w-44" />
              <div className="space-y-4">
                {Array.from({ length: fields }).map((_, f) => (
                  <div key={f} className="space-y-1.5">
                    <Skeleton className="h-3.5 w-24" />
                    <Skeleton className="h-11 w-full rounded-md" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-border-subtle bg-surface p-4">
            <div className="flex gap-3">
              <Skeleton className="size-20 shrink-0 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            </div>
          </div>
          <div className="rounded-xl border border-border-subtle bg-surface p-4">
            <Skeleton className="mb-4 h-5 w-28" />
            <div className="space-y-2.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex justify-between gap-4">
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className="h-3.5 w-20" />
                </div>
              ))}
              <Skeleton className="mt-3 h-7 w-full" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Marketing pages: hero, then a grid of cards. */
export function BrowseSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="mx-auto max-w-[1320px] px-4 py-10 sm:px-6">
      <Status label="Loading" />
      <div className="mb-8 space-y-3" aria-hidden>
        <Skeleton className="h-9 w-80 max-w-full" />
        <Skeleton className="h-4 w-full max-w-md" />
      </div>
      <div
        className="grid grid-cols-1 gap-x-5 gap-y-9 xs:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
        aria-hidden
      >
        {Array.from({ length: count }).map((_, i) => (
          <PropertyCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

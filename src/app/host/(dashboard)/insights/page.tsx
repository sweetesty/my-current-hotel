import Link from "next/link";
import type { Metadata } from "next";
import { Info, Star, TrendingUp } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { formatMoney } from "@/lib/format";
import { getMyProperties, getPublishedProperties } from "@/server/queries/properties";
import { getMyReservations } from "@/server/queries/bookings";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Insights", robots: { index: false, follow: false } };

/**
 * Performance insights.
 *
 * Every figure here is COMPUTED from the host's own bookings and from live
 * listings in the same city. Nothing is a benchmark pulled from the air — if a
 * comparison cannot be derived from real supply, it is not shown rather than
 * invented.
 */
export default async function InsightsPage() {
  const host = await requireMyProfile();
  const listings = await getMyProperties();
  const bookings = await getMyReservations();

  const completed = bookings.filter((b) => b.status === "completed");
  const cancelled = bookings.filter((b) => b.status.startsWith("cancelled"));

  const nightsSold = completed.reduce((n, b) => n + b.nights, 0);
  const earnedMinor = completed.reduce((n, b) => n + b.hostPayoutMinor, 0);

  const avgNightlyMinor = nightsSold
    ? Math.round(completed.reduce((n, b) => n + b.totalMinor, 0) / nightsSold)
    : 0;

  const leadTimes = bookings
    .filter((b) => b.createdAt && b.checkIn)
    .map((b) => (new Date(b.checkIn).getTime() - new Date(b.createdAt).getTime()) / 86_400_000)
    .filter((d) => d >= 0);

  const avgLead = leadTimes.length
    ? Math.round(leadTimes.reduce((a, b) => a + b, 0) / leadTimes.length)
    : null;

  const cancelRate = bookings.length
    ? Math.round((cancelled.length / bookings.length) * 100)
    : 0;

  const rated = listings.filter((p) => p.ratingCount > 0);
  const avgRating = rated.length
    ? rated.reduce((n, p) => n + p.ratingAvg, 0) / rated.length
    : null;

  /**
   * Fetched once, before the loop.
   *
   * This was `(await getPublishedProperties())` INSIDE a .map callback —
   * which cannot await, and would have been one query per listing if it
   * could. The comparison set is the same for every row.
   */
  const market = await getPublishedProperties();

  // Comparison against live local supply, per listing.
  const perListing = listings.map((p) => {
    const local = market
      .filter((o) => o.city === p.city && o.id !== p.id)
      .flatMap((o) => o.units.map((u) => u.baseNightlyMinor))
      .sort((a, b) => a - b);

    const median = local.length ? local[Math.floor(local.length / 2)]! : null;
    const mine = Math.min(...p.units.map((u) => u.baseNightlyMinor));
    const bookingsHere = bookings.filter((b) => b.propertyId === p.id);

    return {
      property: p,
      median,
      mine: Number.isFinite(mine) ? mine : null,
      bookings: bookingsHere.length,
      nights: bookingsHere.filter((b) => b.status === "completed").reduce((n, b) => n + b.nights, 0),
    };
  });

  if (listings.length === 0) {
    return (
      <DashboardShell
        user={host}
        role="host"
        tabs={hostTabs(host.id)}
        groups={hostNav(host.id)}
        title="Insights"
      >
        <EmptyState
          icon={TrendingUp}
          title="Nothing to measure yet"
          description="Insights appear once you have a listing taking bookings."
          primaryAction={{ label: "Create a listing", href: "/host/listings/new" }}
        />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Insights"
      subtitle="Computed from your bookings and from live listings near yours."
    >
      <div className="space-y-5">
        <Alert tone="info" icon={Info} title="Where these come from">
          Every number is derived from your own reservations and from published listings in the
          same city. There are no industry benchmarks here — a comparison we cannot compute from
          real supply is one we do not show.
        </Alert>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Nights sold" value={String(nightsSold)} hint={`${completed.length} completed stays`} />
          <Stat label="Earned" value={formatMoney(earnedMinor, "NGN")} hint="After commission" />
          <Stat
            label="Average nightly"
            value={avgNightlyMinor ? formatMoney(avgNightlyMinor, "NGN") : "—"}
            hint="What guests actually paid"
          />
          <Stat
            label="Cancellation rate"
            value={`${cancelRate}%`}
            hint={`${cancelled.length} of ${bookings.length} bookings`}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Stat
            label="Average lead time"
            value={avgLead === null ? "—" : `${avgLead} days`}
            hint="Booking to check-in"
          />
          <Stat
            label="Average rating"
            value={avgRating === null ? "—" : avgRating.toFixed(1)}
            hint={avgRating === null ? "No reviews yet" : `across ${rated.length} listing${rated.length === 1 ? "" : "s"}`}
          />
          <Stat
            label="Listings live"
            value={`${listings.filter((p) => p.status === "published").length} of ${listings.length}`}
            hint="Published and bookable"
          />
        </div>

        <Card>
          <CardHeader
            title="Your rates against local supply"
            description="Median nightly rate of other published units in the same city."
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left">
              <caption className="sr-only">Rate comparison per listing</caption>
              <thead className="border-y border-border-subtle bg-bg-subtle">
                <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                  <th scope="col" className="px-5 py-3 font-semibold">Listing</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">Your lowest</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">Local median</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">Difference</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">Nights sold</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {perListing.map((row) => {
                  const diff =
                    row.median && row.mine
                      ? Math.round(((row.mine - row.median) / row.median) * 100)
                      : null;

                  return (
                    <tr key={row.property.id}>
                      <th scope="row" className="px-5 py-4 font-normal">
                        <Link
                          href={`/host/listings/${row.property.id}/pricing`}
                          className="block max-w-64 truncate text-body-sm font-medium text-fg hover:text-brand"
                        >
                          {row.property.title}
                        </Link>
                        <span className="block text-body-sm text-fg-subtle">
                          {row.property.city}
                          {row.property.ratingCount > 0 && (
                            <span className="ml-2 inline-flex items-center gap-1">
                              <Star className="size-3 fill-current" aria-hidden />
                              {row.property.ratingAvg.toFixed(1)}
                            </span>
                          )}
                        </span>
                      </th>
                      <td className="px-5 py-4 text-right text-body-sm text-fg tnum">
                        {row.mine ? formatMoney(row.mine, row.property.currency) : "—"}
                      </td>
                      <td className="px-5 py-4 text-right text-body-sm text-fg-muted tnum">
                        {row.median ? formatMoney(row.median, row.property.currency) : "No local supply"}
                      </td>
                      <td className="px-5 py-4 text-right">
                        {diff === null ? (
                          <span className="text-body-sm text-fg-subtle">—</span>
                        ) : (
                          <Badge tone={Math.abs(diff) <= 15 ? "neutral" : diff > 0 ? "warning" : "success"} size="sm">
                            {diff > 0 ? "+" : ""}
                            {diff}%
                          </Badge>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right text-body-sm text-fg-muted tnum">
                        {row.nights}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border-subtle px-5 py-4 text-body-sm text-fg-muted">
            A rate above the median is not automatically wrong — a better property should cost
            more. It is worth a second look when it comes with few nights sold.
          </p>
        </Card>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" asChild>
            <Link href="/host/earnings">Earnings</Link>
          </Button>
          <Button variant="secondary" size="sm" asChild>
            <Link href="/host/calculator">Earnings calculator</Link>
          </Button>
        </div>
      </div>
    </DashboardShell>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card>
      <div className="p-5">
        <p className="text-caption uppercase tracking-wide text-fg-subtle">{label}</p>
        <p className="mt-1 text-h4 text-fg tnum">{value}</p>
        <p className="text-body-sm text-fg-muted">{hint}</p>
      </div>
    </Card>
  );
}

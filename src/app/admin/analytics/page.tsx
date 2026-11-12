import type { Metadata } from "next";
import {
  CalendarCheck, Percent, Repeat, Star, TrendingUp, Users, Wallet, XCircle,
} from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { BookingsChart, RevenueChart } from "@/components/host/revenue-chart";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { StatTile } from "@/components/ui/stat-tile";
import {
  getAllBookings, getAllProperties, getAllUsers, getPlatformSummary, getReviewStats,
} from "@/server/queries/admin";
import { countryName } from "@/lib/countries";
import { formatMoney, formatNumber, formatPercent, formatRating } from "@/lib/format";
import { cn } from "@/lib/utils";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Analytics", robots: { index: false, follow: false } };

const MONTHS = [
  "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06",
  "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12",
];

/**
 * Every figure on this page now comes from the database.
 *
 * It imported the booking, property, review and user FIXTURES and computed
 * its charts from them, under a subtitle reading "everything below is
 * computed from booking rows — no figure here is hard-coded". It was true of
 * the arithmetic and false of the data: an admin reading this saw a platform
 * that does not exist.
 */
export default async function AdminAnalyticsPage() {
  const admin = await requireMyProfile();

  const [summary, bookings, allProperties, users, reviewStats] = await Promise.all([
    getPlatformSummary(),
    getAllBookings(1000),
    getAllProperties(1000),
    getAllUsers(1000),
    getReviewStats(),
  ]);

  const publishedProperties = allProperties.filter((p) => p.status === "published");
  const properties = allProperties;

  // Lookups the JSX below does by id, rebuilt from the real rows.
  const propertiesById = Object.fromEntries(allProperties.map((p) => [p.id, p]));
  const usersById = Object.fromEntries(users.map((u) => [u.id, u]));

  const live = bookings.filter((b) =>
    ["confirmed", "in_stay", "completed", "no_show"].includes(b.status),
  );
  const cancelled = bookings.filter((b) => b.status.startsWith("cancelled"));

  /** GMV and booking count per month, derived from real booking rows. */
  const series = MONTHS.map((month) => {
    const inMonth = live.filter((b) => b.checkIn.startsWith(month));
    return {
      month,
      label: new Date(`${month}-01`).toLocaleDateString("en-GB", { month: "short" }),
      netMinor: inMonth.reduce((s, b) => s + b.totalMinor, 0),
      bookings: inMonth.length,
    };
  });

  /* ------------------------------------------------- supply & demand */

  const byCountry = Object.values(
    publishedProperties.reduce<Record<string, { country: string; listings: number; bookings: number; gmv: number }>>(
      (acc, p) => {
        // Real rows carry a country CODE; the fixtures carried a name.
        const country = countryName(p.countryCode);
        acc[country] ??= { country, listings: 0, bookings: 0, gmv: 0 };
        acc[country].listings += 1;
        const forProperty = live.filter((b) => b.propertyId === p.id);
        acc[country].bookings += forProperty.length;
        acc[country].gmv += forProperty.reduce((s, b) => s + b.totalMinor, 0);
        return acc;
      },
      {},
    ),
  ).sort((a, b) => b.gmv - a.gmv);

  const maxGmv = Math.max(...byCountry.map((c) => c.gmv), 1);

  /** Repeat-booking rate: guests with more than one live booking. */
  const guestCounts = live.reduce<Record<string, number>>((acc, b) => {
    acc[b.guestId] = (acc[b.guestId] ?? 0) + 1;
    return acc;
  }, {});
  const repeatGuests = Object.values(guestCounts).filter((n) => n > 1).length;
  const repeatRate = Object.keys(guestCounts).length
    ? repeatGuests / Object.keys(guestCounts).length
    : 0;

  const avgNights = live.length
    ? live.reduce((s, b) => s + b.nights, 0) / live.length
    : 0;

  const avgLeadTimeDays = live.length
    ? live.reduce((s, b) => {
        const created = new Date(b.createdAt).getTime();
        const checkIn = new Date(`${b.checkIn}T00:00:00Z`).getTime();
        return s + Math.max(0, (checkIn - created) / 86_400_000);
      }, 0) / live.length
    : 0;

  const avgRating = reviewStats.average;

  const instantShare = publishedProperties.length
    ? publishedProperties.filter((p) => p.bookingMode === "instant").length / publishedProperties.length
    : 0;

  /* ------------------------------------------------------ top listings */

  const topListings = Object.values(
    live.reduce<Record<string, { id: string; gmv: number; count: number }>>((acc, b) => {
      acc[b.propertyId] ??= { id: b.propertyId, gmv: 0, count: 0 };
      acc[b.propertyId].gmv += b.totalMinor;
      acc[b.propertyId].count += 1;
      return acc;
    }, {}),
  )
    .sort((a, b) => b.gmv - a.gmv)
    .slice(0, 6);

  const topHosts = Object.values(
    live.reduce<Record<string, { id: string; gmv: number; count: number }>>((acc, b) => {
      acc[b.hostId] ??= { id: b.hostId, gmv: 0, count: 0 };
      acc[b.hostId].gmv += b.totalMinor;
      acc[b.hostId].count += 1;
      return acc;
    }, {}),
  )
    .sort((a, b) => b.gmv - a.gmv)
    .slice(0, 5);

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Analytics"
      subtitle="Everything below is computed from booking rows — no figure here is hard-coded."
    >
      <div className="space-y-6">
        {/* ------------------------------------------------- headline KPIs */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            label="Gross booking value"
            value={formatMoney(summary.gmvMinor, "NGN", { compact: true })}
            icon={TrendingUp}
            tone="brand"
            sublabel={`${formatNumber(summary.bookingCount)} bookings`}
          />
          <StatTile
            label="Platform revenue"
            value={formatMoney(summary.revenueMinor, "NGN", { compact: true })}
            icon={Percent}
            tone="success"
            sublabel={`${formatPercent(summary.revenueMinor / Math.max(1, summary.gmvMinor), "en-NG", 1)} take rate`}
          />
          <StatTile
            label="Average booking"
            value={formatMoney(summary.averageBookingMinor, "NGN", { compact: true })}
            icon={Wallet}
            sublabel={`${avgNights.toFixed(1)} nights average`}
          />
          <StatTile
            label="Cancellation rate"
            value={formatPercent(summary.cancellationRate, "en-NG", 1)}
            icon={XCircle}
            tone={summary.cancellationRate > 0.15 ? "warning" : "neutral"}
            sublabel={`${cancelled.length} cancelled`}
          />
        </div>

        {/* ------------------------------------------------------- charts */}
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Gross booking value by month" description="By check-in date, 2026" />
            <div className="px-3 pb-4">
              <RevenueChart data={series} currency="NGN" height={300} />
            </div>
          </Card>

          <Card>
            <CardHeader title="Bookings by month" />
            <div className="px-3 pb-4">
              <BookingsChart data={series} height={300} />
            </div>
          </Card>
        </div>

        {/* ------------------------------------------ marketplace health */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            label="Repeat guest rate"
            value={formatPercent(repeatRate, "en-NG", 0)}
            icon={Repeat}
            tone={repeatRate > 0.3 ? "success" : "neutral"}
            sublabel={`${repeatGuests} of ${Object.keys(guestCounts).length} guests`}
          />
          <StatTile
            label="Average lead time"
            value={`${Math.round(avgLeadTimeDays)} days`}
            icon={CalendarCheck}
            sublabel="Booking to check-in"
          />
          <StatTile
            label="Average rating"
            value={avgRating ? formatRating(avgRating) : "—"}
            icon={Star}
            tone={avgRating >= 4.5 ? "success" : "neutral"}
            sublabel={`${reviewStats.count} published reviews`}
          />
          <StatTile
            label="Instant book share"
            value={formatPercent(instantShare, "en-NG", 0)}
            icon={Users}
            sublabel={`${publishedProperties.length} live listings`}
          />
        </div>

        {/* ------------------------------------------------ market split */}
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader
              title="Markets"
              description="Where the money is actually coming from"
            />
            <div className="px-5 pb-5">
              <ul className="space-y-4">
                {byCountry.map((row) => (
                  <li key={row.country}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3">
                      <span className="text-body text-fg">{row.country}</span>
                      <span className="text-body font-semibold text-fg tnum">
                        {formatMoney(row.gmv, "NGN", { compact: true })}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-bg-muted">
                      <div
                        className="h-full rounded-full bg-brand transition-[width] duration-500"
                        style={{ width: `${(row.gmv / maxGmv) * 100}%` }}
                      />
                    </div>
                    <p className="mt-1 text-body-sm text-fg-subtle tnum">
                      {row.listings} listing{row.listings === 1 ? "" : "s"} · {row.bookings} booking
                      {row.bookings === 1 ? "" : "s"}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </Card>

          <Card>
            <CardHeader title="Supply pipeline" description="Listings by status" />
            <div className="px-5 pb-5">
              <ul className="space-y-3">
                {(
                  [
                    ["published", "Live", "success"],
                    ["pending_review", "Awaiting review", "warning"],
                    ["changes_requested", "Changes requested", "warning"],
                    ["draft", "Draft", "neutral"],
                    ["unpublished", "Unlisted", "neutral"],
                    ["suspended", "Suspended", "danger"],
                  ] as const
                ).map(([status, label, tone]) => {
                  const count = properties.filter((p) => p.status === status).length;
                  const share = properties.length ? count / properties.length : 0;
                  return (
                    <li key={status} className="flex items-center gap-3">
                      <span className="w-40 shrink-0 text-body-sm text-fg-muted">{label}</span>
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg-muted">
                        <span
                          className={cn(
                            "block h-full rounded-full",
                            tone === "success" && "bg-success",
                            tone === "warning" && "bg-warning",
                            tone === "danger" && "bg-danger",
                            tone === "neutral" && "bg-border-strong",
                          )}
                          style={{ width: `${share * 100}%` }}
                        />
                      </span>
                      <span className="w-8 shrink-0 text-right text-body-sm text-fg tnum">
                        {count}
                      </span>
                    </li>
                  );
                })}
              </ul>

              <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-border-subtle pt-4">
                <div>
                  <dt className="text-body-sm text-fg-muted">Total users</dt>
                  <dd className="text-h3 text-fg tnum">{formatNumber(users.length)}</dd>
                </div>
                <div>
                  <dt className="text-body-sm text-fg-muted">Active hosts</dt>
                  <dd className="text-h3 text-fg tnum">
                    {formatNumber(users.filter((u) => u.roles.includes("host")).length)}
                  </dd>
                </div>
              </dl>
            </div>
          </Card>
        </div>

        {/* -------------------------------------------- top performers */}
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader title="Top listings by value" />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left">
                <caption className="sr-only">Highest grossing listings</caption>
                <thead className="border-y border-border-subtle bg-bg-subtle">
                  <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                    <th scope="col" className="px-5 py-2.5 font-semibold">Listing</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">Bookings</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {topListings.map((row) => {
                    const property = propertiesById[row.id]!;
                    return (
                      <tr key={row.id}>
                        <th scope="row" className="px-5 py-3 font-normal">
                          <span className="block truncate text-body-sm font-medium text-fg">
                            {property.title}
                          </span>
                          <span className="block text-body-sm text-fg-muted">
                            {property.city}, {countryName(property.countryCode)}
                          </span>
                        </th>
                        <td className="px-5 py-3 text-right text-body-sm text-fg-muted tnum">
                          {row.count}
                        </td>
                        <td className="px-5 py-3 text-right text-body-sm font-medium text-fg tnum">
                          {formatMoney(row.gmv, "NGN", { compact: true })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <CardHeader title="Top hosts by value" />
            <div className="px-5 pb-5">
              <ul className="space-y-3">
                {topHosts.map((row, i) => {
                  const host = usersById[row.id]!;
                  return (
                    <li key={row.id} className="flex items-center gap-3">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-bg-muted text-caption font-semibold text-fg-muted tnum">
                        {i + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-body font-medium text-fg">
                          {host.displayName}
                          {host.isSuperhost && (
                            <Badge tone="accent" size="sm" className="ml-2">
                              Superhost
                            </Badge>
                          )}
                        </p>
                        <p className="text-body-sm text-fg-muted tnum">
                          {row.count} booking{row.count === 1 ? "" : "s"}
                        </p>
                      </div>
                      <span className="shrink-0 text-body font-semibold text-fg tnum">
                        {formatMoney(row.gmv, "NGN", { compact: true })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </Card>
        </div>
      </div>
    </DashboardShell>
  );
}

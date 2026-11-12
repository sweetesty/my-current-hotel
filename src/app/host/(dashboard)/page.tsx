import Link from "next/link";
import type { Metadata } from "next";
import {
  AlertTriangle, ArrowRight, CalendarCheck, CalendarDays, Clock, Home,
  LogIn, LogOut, MessageSquare, Plus, TrendingUp, Users, Wallet,
} from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { OccupancyChart, RevenueChart } from "@/components/host/revenue-chart";
import { BookingStatusBadge, PropertyStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState, SampleDataNotice } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { Meter, StatTile } from "@/components/ui/stat-tile";
import { occupancyRate } from "@/lib/availability";
import { formatDate, formatMoney, formatRelativeTime } from "@/lib/format";
import { getMyThreads } from "@/server/queries/messaging";
import { getMyEarnings, getMyMonthlyEarnings, getMyPayouts } from "@/server/queries/finance";
import { getMyReservations } from "@/server/queries/bookings";
import { getMyProperties, getMyPropertyMap, getPropertyById } from "@/server/queries/properties";
import { getPublicProfiles, requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Host overview",
  robots: { index: false, follow: false },
};

/**
 * Today, and the month around it, read when the page renders.
 *
 * These were pinned to the sample data's reference date, so "arriving
 * today" and "departing today" were answers about 2 November however long
 * ago that was — a host would never see an arrival on the day it happened.
 */
const NOW = new Date();
const TODAY = NOW.toISOString().slice(0, 10);
const MONTH_START = new Date(NOW.getFullYear(), NOW.getMonth(), 1).toISOString().slice(0, 10);
const MONTH_END = new Date(NOW.getFullYear(), NOW.getMonth() + 1, 0).toISOString().slice(0, 10);

export default async function HostOverviewPage() {
  const host = await requireMyProfile();

  const [propertyMap, properties, bookings, threads] = await Promise.all([
    getMyPropertyMap(),
    getMyProperties(),
    getMyReservations(),
    getMyThreads(),
  ]);

  /**
   * Everyone named on this page, resolved once.
   *
   * usersById was a synchronous fixture map read inside JSX callbacks; the
   * query is async and cannot go there. Collecting the ids first is also one
   * round trip rather than one per row — and it has to come AFTER the
   * bookings and threads it reads its ids from.
   */
  const userMap = await getPublicProfiles([
    ...bookings.map((booking) => booking.guestId),
    ...threads.flatMap((thread) => thread.participantIds),
  ]);

  const live = properties.filter((p) => p.status === "published");
  const needsAttention = properties.filter((p) =>
    ["changes_requested", "draft", "pending_review"].includes(p.status),
  );

  const pending = bookings.filter((b) => b.status === "pending_host");
  const confirmed = bookings.filter((b) => b.status === "confirmed");
  const staying = bookings.filter((b) => b.status === "in_stay");

  const arrivals = bookings.filter((b) => b.checkIn === TODAY && b.status !== "cancelled_guest");
  const departures = bookings.filter((b) => b.checkOut === TODAY);

  const monthEarnings = await getMyEarnings();
  const allTime = await getMyEarnings();
  const series = await getMyMonthlyEarnings(12);
  const payouts = await getMyPayouts();
  const nextPayout = payouts.find((p) => p.status === "scheduled" || p.status === "processing");

  const occupancy = occupancyRate(bookings, properties, MONTH_START, MONTH_END) * 100;

  // Month-over-month delta from the real series, not an invented figure.
  const thisMonth = series[series.length - 1]?.netMinor ?? 0;
  const lastMonth = series[series.length - 2]?.netMinor ?? 0;
  const delta = lastMonth > 0 ? ((thisMonth - lastMonth) / lastMonth) * 100 : null;

  const occupancySeries = series.slice(-6).map((s) => {
    const monthBookings = bookings.filter((b) => b.checkIn.startsWith(s.month));
    const nights = monthBookings.reduce((n, b) => n + b.nights, 0);
    const capacity = properties.reduce(
      (n, p) => n + p.units.reduce((u, unit) => u + unit.instanceCount, 0) * 30,
      0,
    );
    return { label: s.label, occupancy: capacity ? Math.min(100, (nights / capacity) * 100) : 0 };
  });

  const unreadThreads = threads.filter((t) => t.unreadFor.includes(host.id));

  const activity = [
    ...bookings.slice(0, 4).map((b) => ({
      id: `b_${b.id}`,
      at: b.confirmedAt ?? b.createdAt,
      icon: CalendarCheck,
      title: `${userMap[b.guestId]?.displayName} · ${b.ref}`,
      body: `${propertyMap[b.propertyId]?.title} · ${formatDate(b.checkIn, "en-GB")}–${formatDate(b.checkOut, "en-GB")}`,
      href: `/host/reservations/${b.ref}`,
    })),
    ...payouts.slice(0, 2).map((p) => ({
      id: `p_${p.id}`,
      at: p.paidAt ?? p.scheduledFor,
      icon: Wallet,
      title: `Payout ${p.reference}`,
      body: `${formatMoney(p.amountMinor, p.currency)} to ${p.bankName} ••••${p.accountLast4}`,
      href: "/host/earnings/payouts",
    })),
    /**
     * The host's whole dashboard used to die here.
     *
     *     Cannot read properties of undefined (reading 'body')
     *
     * `t.messages[t.messages.length - 1]!` — the `!` asserted that an unread
     * thread always carries its messages. It does not: the list query returns
     * threads without hydrating every message, and a thread whose only
     * message is awaiting moderation has none the host may read. On an empty
     * array that index is -1, which is undefined, and the assertion turned a
     * missing preview into a crashed page.
     *
     * This is almost certainly the "messaging a guest as a host didn't work"
     * you hit: the send itself was fine — the screen behind it threw.
     *
     * The query layer already maps the readable column into `body`, so a
     * missing preview here means there is no message to show — not that the
     * text is hidden.
     */
    ...unreadThreads.slice(0, 2).map((t) => {
      const latest = t.messages?.at(-1);
      const preview = latest?.body ?? "";

      return {
        id: `t_${t.id}`,
        at: t.lastMessageAt,
        icon: MessageSquare,
        title: `Message from ${userMap[t.participantIds.find((i) => i !== host.id) ?? ""]?.displayName ?? "a guest"}`,
        body: preview ? preview.slice(0, 90) : "Open the conversation to read it.",
        href: `/host/inbox?thread=${t.id}`,
      };
    }),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 6);

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title={`Good morning, ${host.givenName}`}
      subtitle={`${live.length} live ${live.length === 1 ? "listing" : "listings"} · ${confirmed.length + staying.length} upcoming reservations`}
      actions={
        <>
          <Button variant="secondary" asChild>
            <Link href="/host/calendar">Open calendar</Link>
          </Button>
          <Button asChild leadingIcon={<Plus aria-hidden />}>
            <Link href="/host/listings/new">New listing</Link>
          </Button>
        </>
      }
      banner={<SampleDataNotice />}
    >
      <div className="space-y-6">
        {/* ------------------------------------------------- needs action */}
        {pending.length > 0 && (
          <Alert
            tone="warning"
            title={`${pending.length} booking request${pending.length === 1 ? "" : "s"} waiting for you`}
            icon={Clock}
            action={
              <Button size="sm" asChild>
                <Link href="/host/reservations?status=pending_host">Review</Link>
              </Button>
            }
          >
            Requests expire automatically after 24 hours. Declining or expiring too often affects
            your search ranking.
          </Alert>
        )}

        {needsAttention.length > 0 && (
          <Alert
            tone="info"
            title={`${needsAttention.length} listing${needsAttention.length === 1 ? "" : "s"} need${needsAttention.length === 1 ? "s" : ""} your attention`}
            icon={AlertTriangle}
            action={
              <Button size="sm" variant="secondary" asChild>
                <Link href="/host/listings">View listings</Link>
              </Button>
            }
          >
            {needsAttention.map((p) => p.title).join(", ")}
          </Alert>
        )}

        {/* ----------------------------------------------------- KPI tiles */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            label="Net earnings this month"
            value={formatMoney(monthEarnings.netMinor, monthEarnings.currency, { compact: true })}
            icon={TrendingUp}
            tone="brand"
            delta={delta != null ? { value: delta, label: "vs last month" } : undefined}
            sublabel={delta == null ? "No comparable month yet" : undefined}
            href="/host/earnings"
          />
          <StatTile
            label="Confirmed reservations"
            value={confirmed.length + staying.length}
            icon={CalendarCheck}
            tone="success"
            sublabel={`${pending.length} awaiting your response`}
            href="/host/reservations"
          />
          <StatTile
            label="Occupancy this month"
            value={`${occupancy.toFixed(0)}%`}
            icon={CalendarDays}
            tone={occupancy >= 50 ? "success" : "warning"}
            sublabel={`Across ${properties.reduce((n, p) => n + p.units.reduce((u, unit) => u + unit.instanceCount, 0), 0)} rooms`}
            href="/host/insights"
          />
          <StatTile
            label="Next payout"
            value={nextPayout ? formatMoney(nextPayout.amountMinor, nextPayout.currency, { compact: true }) : "—"}
            icon={Wallet}
            tone="neutral"
            sublabel={
              nextPayout
                ? `${formatDate(nextPayout.scheduledFor.slice(0, 10), "en-GB")} · ${nextPayout.bankName}`
                : "Nothing scheduled"
            }
            href="/host/earnings/payouts"
          />
        </div>

        {/* --------------------------------------------------- today view */}
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader
              title="Today"
              description={formatDate(TODAY, "en-GB", "long")}
              action={
                <Button size="sm" variant="ghost" asChild trailingIcon={<ArrowRight aria-hidden />}>
                  <Link href="/host/reservations">All reservations</Link>
                </Button>
              }
            />
            <div className="grid gap-px border-t border-border-subtle bg-border-subtle sm:grid-cols-3">
              {[
                { label: "Arrivals", count: arrivals.length, Icon: LogIn, tone: "text-success" },
                { label: "Departures", count: departures.length, Icon: LogOut, tone: "text-info" },
                { label: "In house", count: staying.length, Icon: Users, tone: "text-brand" },
              ].map(({ label, count, Icon, tone }) => (
                <div key={label} className="bg-surface p-4">
                  <p className="flex items-center gap-2 text-body-sm text-fg-muted">
                    <Icon className={`size-4 ${tone}`} aria-hidden />
                    {label}
                  </p>
                  <p className="mt-1 text-h2 text-fg tnum">{count}</p>
                </div>
              ))}
            </div>

            <div className="border-t border-border-subtle p-5">
              {staying.length === 0 && arrivals.length === 0 && departures.length === 0 ? (
                <p className="text-body text-fg-muted">
                  Nothing moving today. Your next arrival is{" "}
                  {confirmed[0] ? formatDate(confirmed[0].checkIn, "en-GB", "long") : "not yet booked"}.
                </p>
              ) : (
                <ul className="space-y-3">
                  {[...staying, ...arrivals, ...departures].slice(0, 4).map((b) => {
                    const property = propertyMap[b.propertyId]!;
                    const guest = userMap[b.guestId]!;
                    return (
                      <li key={b.id} className="flex items-center gap-3">
                        <span className="relative size-10 shrink-0 overflow-hidden rounded-md bg-bg-muted">
                          {property.photos[0] && (
                            <SafeImage
                              src={property.photos[0].url}
                              alt=""
                              fill
                              sizes="40px"
                              className="object-cover"
                              wrapperClassName="absolute inset-0"
                            />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-body font-medium text-fg">
                            {guest.displayName} · {property.title}
                          </p>
                          <p className="truncate text-body-sm text-fg-muted tnum">
                            {formatDate(b.checkIn, "en-GB")} → {formatDate(b.checkOut, "en-GB")} ·{" "}
                            {b.adults + b.children} guests
                            {b.instanceLabel && ` · ${b.instanceLabel}`}
                          </p>
                        </div>
                        <BookingStatusBadge status={b.status} size="sm" />
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Performance" description="Rolling 30 days" />
            <div className="space-y-5 px-5 pb-5">
              <Meter
                label="Occupancy"
                value={occupancy}
                tone={occupancy >= 60 ? "success" : occupancy >= 35 ? "brand" : "warning"}
                description={occupancy < 50 ? "Below the 50% mark — consider a weekday rate." : undefined}
              />
              <Meter
                label="Response rate"
                value={host.responseRatePct ?? 0}
                tone={(host.responseRatePct ?? 0) >= 90 ? "success" : "warning"}
                description={`Typically replies in ${host.responseTimeMins ?? 0} minutes`}
              />
              <Meter
                label="Listing completeness"
                value={
                  (live.reduce((n, p) => n + Math.min(1, p.photos.length / 6), 0) /
                    Math.max(1, live.length)) *
                  100
                }
                tone="brand"
                description="Listings with 6+ photos get noticeably more bookings."
              />

              <dl className="space-y-2 border-t border-border-subtle pt-4 text-body-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-fg-muted">All-time net</dt>
                  <dd className="font-semibold text-fg tnum">
                    {formatMoney(allTime.netMinor, allTime.currency, { compact: true })}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-fg-muted">Commission paid</dt>
                  <dd className="font-medium text-fg tnum">
                    {formatMoney(allTime.commissionMinor, allTime.currency, { compact: true })}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-fg-muted">Average booking</dt>
                  <dd className="font-medium text-fg tnum">
                    {formatMoney(allTime.averageBookingMinor, allTime.currency, { compact: true })}
                  </dd>
                </div>
              </dl>
            </div>
          </Card>
        </div>

        {/* -------------------------------------------------------- charts */}
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader
              title="Net earnings"
              description="After commission, last 12 months"
              action={
                <Button size="sm" variant="ghost" asChild trailingIcon={<ArrowRight aria-hidden />}>
                  <Link href="/host/earnings">Earnings</Link>
                </Button>
              }
            />
            <div className="px-3 pb-4">
              <RevenueChart data={series} currency={allTime.currency} />
            </div>
          </Card>

          <Card>
            <CardHeader title="Occupancy" description="Last 6 months" />
            <div className="px-3 pb-4">
              <OccupancyChart data={occupancySeries} />
            </div>
          </Card>
        </div>

        {/* ------------------------------------------------------ activity */}
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader title="Recent activity" />
            <div className="px-5 pb-5">
              {activity.length === 0 ? (
                <p className="text-body text-fg-muted">Nothing yet.</p>
              ) : (
                <ul className="space-y-4">
                  {activity.map((a) => (
                    <li key={a.id} className="flex gap-3">
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-bg-muted text-fg-muted">
                        <a.icon className="size-4" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <Link href={a.href} className="block truncate text-body font-medium text-fg hover:text-brand">
                          {a.title}
                        </Link>
                        <p className="truncate text-body-sm text-fg-muted">{a.body}</p>
                      </div>
                      <span className="shrink-0 text-caption text-fg-subtle">
                        {formatRelativeTime(a.at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Your listings"
              action={
                <Button size="sm" variant="ghost" asChild trailingIcon={<ArrowRight aria-hidden />}>
                  <Link href="/host/listings">Manage</Link>
                </Button>
              }
            />
            <div className="px-5 pb-5">
              {properties.length === 0 ? (
                <EmptyState
                  icon={Home}
                  size="sm"
                  title="No listings yet"
                  description="Add your first property and we'll walk you through it."
                  primaryAction={{ label: "Create a listing", href: "/host/listings/new" }}
                />
              ) : (
                <ul className="space-y-3">
                  {properties.map((p) => {
                    const upcoming = bookings.filter(
                      (b) => b.propertyId === p.id && ["confirmed", "in_stay"].includes(b.status),
                    ).length;
                    return (
                      <li key={p.id} className="flex items-center gap-3">
                        <span className="relative size-12 shrink-0 overflow-hidden rounded-md bg-bg-muted">
                          {p.photos[0] && (
                            <SafeImage
                              src={p.photos[0].url}
                              alt=""
                              fill
                              sizes="48px"
                              className="object-cover"
                              wrapperClassName="absolute inset-0"
                            />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/host/listings/${p.id}`}
                            className="block truncate text-body font-medium text-fg hover:text-brand"
                          >
                            {p.title}
                          </Link>
                          <p className="truncate text-body-sm text-fg-muted tnum">
                            {formatMoney(p.minNightlyMinor, p.currency)} / night · {upcoming} upcoming
                          </p>
                        </div>
                        <PropertyStatusBadge status={p.status} size="sm" />
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Card>
        </div>
      </div>
    </DashboardShell>
  );
}

import Link from "next/link";
import type { Metadata } from "next";
import {
  AlertTriangle, ArrowRight, Banknote, Download, Percent, Receipt, TrendingUp, Wallet,
} from "lucide-react";

import { BookingsChart, RevenueChart } from "@/components/host/revenue-chart";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { PayoutStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { StatTile } from "@/components/ui/stat-tile";
import { formatDate, formatMoney, formatPercent } from "@/lib/format";
import { getMyEarnings, getMyMonthlyEarnings, getMyPayouts } from "@/server/queries/finance";
import { getMyReservations } from "@/server/queries/bookings";
import { getMyPropertyMap, getPropertyById } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Earnings", robots: { index: false, follow: false } };

export default async function HostEarningsPage() {
  const host = await requireMyProfile();

  const propertyMap = await getMyPropertyMap();
  const earnings = await getMyEarnings();
  const series = await getMyMonthlyEarnings(12);
  const payouts = await getMyPayouts();
  const bookings = await getMyReservations();

  const onHold = payouts.filter((p) => p.status === "on_hold");
  const commissionRate = earnings.grossMinor
    ? earnings.commissionMinor / earnings.grossMinor
    : 0;

  const thisMonth = series[series.length - 1]?.netMinor ?? 0;
  const lastMonth = series[series.length - 2]?.netMinor ?? 0;
  const delta = lastMonth > 0 ? ((thisMonth - lastMonth) / lastMonth) * 100 : null;

  /** Per-property contribution, so a host can see which place is actually carrying them. */
  const byProperty = Object.values(
    bookings
      .filter((b) => ["confirmed", "in_stay", "completed", "no_show"].includes(b.status))
      .reduce<Record<string, { id: string; title: string; net: number; count: number }>>((acc, b) => {
        const p = propertyMap[b.propertyId]!;
        acc[b.propertyId] ??= { id: b.propertyId, title: p.title, net: 0, count: 0 };
        acc[b.propertyId]!.net += b.hostPayoutMinor;
        acc[b.propertyId]!.count += 1;
        return acc;
      }, {}),
  ).sort((a, b) => b.net - a.net);

  const maxNet = Math.max(...byProperty.map((p) => p.net), 1);

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Earnings"
      subtitle="Everything after commission, reconciled against your payouts."
      actions={
        <>
          <Button variant="secondary" leadingIcon={<Download aria-hidden />} asChild>
            <Link href="/host/earnings/statements">Tax statements</Link>
          </Button>
          <Button asChild>
            <Link href="/host/earnings/payouts">View payouts</Link>
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        {onHold.length > 0 && (
          <Alert
            tone="warning"
            title={`${formatMoney(earnings.onHoldMinor, earnings.currency)} is on hold`}
            icon={AlertTriangle}
            action={
              <Button size="sm" variant="secondary" asChild>
                <Link href="/host/earnings/payouts">Details</Link>
              </Button>
            }
          >
            {onHold[0]!.holdReason}
          </Alert>
        )}

        {/* --------------------------------------------------------- tiles */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            label="Gross bookings"
            value={formatMoney(earnings.grossMinor, earnings.currency, { compact: true })}
            icon={Receipt}
            sublabel={`${earnings.bookingCount} reservations`}
          />
          <StatTile
            label="Platform commission"
            value={formatMoney(earnings.commissionMinor, earnings.currency, { compact: true })}
            icon={Percent}
            tone="neutral"
            sublabel={`${formatPercent(commissionRate, "en-NG", 1)} effective rate`}
          />
          <StatTile
            label="Net earnings"
            value={formatMoney(earnings.netMinor, earnings.currency, { compact: true })}
            icon={TrendingUp}
            tone="brand"
            delta={delta != null ? { value: delta, label: "vs last month" } : undefined}
          />
          <StatTile
            label="Awaiting payout"
            value={formatMoney(earnings.pendingPayoutMinor, earnings.currency, { compact: true })}
            icon={Wallet}
            tone={earnings.onHoldMinor > 0 ? "warning" : "success"}
            sublabel={
              earnings.onHoldMinor > 0
                ? `${formatMoney(earnings.onHoldMinor, earnings.currency, { compact: true })} on hold`
                : "Releases 24h after check-in"
            }
            href="/host/earnings/payouts"
          />
        </div>

        {/* -------------------------------------------------------- charts */}
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Net earnings by month" description="Last 12 months, after commission" />
            <div className="px-3 pb-4">
              <RevenueChart data={series} currency={earnings.currency} height={300} />
            </div>
          </Card>

          <Card>
            <CardHeader title="Bookings by month" />
            <div className="px-3 pb-4">
              <BookingsChart data={series} height={300} />
            </div>
          </Card>
        </div>

        {/* ------------------------------------------- property contribution */}
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader title="Where the money comes from" description="Net earnings by property, all time" />
            <div className="px-5 pb-5">
              <ul className="space-y-4">
                {byProperty.map((p) => (
                  <li key={p.id}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3">
                      <Link
                        href={`/host/listings/${p.id}`}
                        className="min-w-0 truncate text-body text-fg hover:text-brand"
                      >
                        {p.title}
                      </Link>
                      <span className="shrink-0 text-body font-semibold text-fg tnum">
                        {formatMoney(p.net, earnings.currency, { compact: true })}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-bg-muted">
                      <div
                        className="h-full rounded-full bg-brand transition-[width] duration-500"
                        style={{ width: `${(p.net / maxNet) * 100}%` }}
                      />
                    </div>
                    <p className="mt-1 text-body-sm text-fg-subtle tnum">
                      {p.count} booking{p.count === 1 ? "" : "s"} ·{" "}
                      {formatMoney(Math.round(p.net / p.count), earnings.currency)} average
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Recent payouts"
              action={
                <Button size="sm" variant="ghost" asChild trailingIcon={<ArrowRight aria-hidden />}>
                  <Link href="/host/earnings/payouts">All payouts</Link>
                </Button>
              }
            />
            <div className="px-5 pb-5">
              <ul className="space-y-3">
                {payouts.slice(0, 5).map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-3 last:border-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-body font-medium text-fg">
                        <Banknote className="size-4 shrink-0 text-fg-muted" aria-hidden />
                        {formatMoney(p.amountMinor, p.currency)}
                      </p>
                      <p className="text-body-sm text-fg-muted tnum">
                        {p.reference} · {p.bankName} ••••{p.accountLast4}
                      </p>
                      <p className="text-body-sm text-fg-subtle tnum">
                        {p.paidAt
                          ? `Paid ${formatDate(p.paidAt.slice(0, 10), "en-GB")}`
                          : `Scheduled ${formatDate(p.scheduledFor.slice(0, 10), "en-GB")}`}
                      </p>
                    </div>
                    <PayoutStatusBadge status={p.status} size="sm" />
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        </div>

        {/* -------------------------------------------------- how it works */}
        <Card>
          <CardHeader title="How your money moves" />
          <div className="grid gap-px border-t border-border-subtle bg-border-subtle sm:grid-cols-4">
            {[
              { step: "1", title: "Guest pays us", body: "We collect the full amount when the booking is confirmed. The host never handles the card." },
              { step: "2", title: "We hold it", body: "Funds sit with us through the stay, which is what lets us refund a guest if something is badly wrong." },
              { step: "3", title: "Commission deducted", body: `${formatPercent(commissionRate, "en-NG", 1)} of the accommodation total, shown on every reservation before you accept.` },
              { step: "4", title: "Payout released", body: "24 hours after check-in, batched into your next scheduled transfer." },
            ].map((s) => (
              <div key={s.step} className="bg-surface p-5">
                <span className="mb-2 flex size-7 items-center justify-center rounded-full bg-brand-subtle text-body-sm font-semibold text-brand-subtle-fg tnum">
                  {s.step}
                </span>
                <p className="text-body font-semibold text-fg">{s.title}</p>
                <p className="mt-1 text-body-sm text-fg-muted">{s.body}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}

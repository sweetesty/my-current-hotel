import Link from "next/link";
import type { Metadata } from "next";
import {
  AlertTriangle, ArrowRight, Banknote, Percent, RefreshCcw, TrendingUp, Wallet,
} from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { PaymentStatusBadge, PayoutStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { StatTile } from "@/components/ui/stat-tile";
import { formatDate, formatMoney, formatNumber, formatPercent } from "@/lib/format";
import {
  getAllBookings,
  getAllPayouts,
  getAllProperties,
  getAllUsers,
  getPlatformSummary,
} from "@/server/queries/admin";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Payment monitoring",
  robots: { index: false, follow: false },
};

export default async function AdminFinancePage() {
  const admin = await requireMyProfile();
  const [summary, payouts, bookings, properties, users] = await Promise.all([
    getPlatformSummary(),
    getAllPayouts(),
    getAllBookings(500),
    getAllProperties(500),
    getAllUsers(500),
  ]);

  const propertyMap = Object.fromEntries(properties.map((x) => [x.id, x]));
  const userMap = Object.fromEntries(users.map((x) => [x.id, x]));

  const held = payouts.filter((p) => p.status === "on_hold");
  const scheduled = payouts.filter((p) => p.status === "scheduled" || p.status === "processing");
  const failed = payouts.filter((p) => p.status === "failed" || p.status === "reversed");

  const failedPayments = bookings.filter(
    (b) => b.paymentStatus === "failed" || b.paymentStatus === "disputed",
  );
  const refunded = bookings.filter((b) => b.refundMinor);

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Payment monitoring"
      subtitle="Money in, money out, and anything stuck in between."
      actions={
        <Button variant="secondary" asChild>
          <Link href="/admin/finance/disputes">Disputes</Link>
        </Button>
      }
    >
      <div className="space-y-6">
        {held.length > 0 && (
          <Alert
            tone="warning"
            title={`${held.length} payout${held.length === 1 ? "" : "s"} on hold`}
            icon={AlertTriangle}
            action={
              <Button size="sm" variant="secondary" asChild>
                <Link href="/admin/finance/disputes">Review claims</Link>
              </Button>
            }
          >
            {formatMoney(held.reduce((s, p) => s + p.amountMinor, 0), "NGN")} is withheld pending
            dispute resolution. Hosts can see the reason on their own payout page.
          </Alert>
        )}

        {/* ---------------------------------------------------------- KPIs */}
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
            label="Host liability"
            value={formatMoney(summary.hostLiabilityMinor, "NGN", { compact: true })}
            icon={Wallet}
            tone="warning"
            sublabel="Owed but not yet transferred"
          />
          <StatTile
            label="Refunded"
            value={formatMoney(summary.refundedMinor, "NGN", { compact: true })}
            icon={RefreshCcw}
            sublabel={`${refunded.length} bookings`}
          />
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* ------------------------------------------------- payout runs */}
          <Card>
            <CardHeader
              title="Payout runs"
              description={`${scheduled.length} scheduled · ${held.length} held · ${failed.length} failed`}
              action={
                <Button size="sm" variant="ghost" asChild trailingIcon={<ArrowRight aria-hidden />}>
                  <Link href="/admin/finance/payouts">All payouts</Link>
                </Button>
              }
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left">
                <caption className="sr-only">Payout runs</caption>
                <thead className="border-y border-border-subtle bg-bg-subtle">
                  <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                    <th scope="col" className="px-5 py-3 font-semibold">Reference</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Host</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Status</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {payouts.map((p) => (
                    <tr key={p.id}>
                      <th scope="row" className="px-5 py-3.5 font-normal">
                        <span className="block text-body-sm font-medium text-fg tnum">{p.reference}</span>
                        <span className="block text-body-sm text-fg-subtle tnum">
                          {p.paidAt
                            ? formatDate(p.paidAt.slice(0, 10), "en-GB")
                            : formatDate(p.scheduledFor.slice(0, 10), "en-GB")}
                        </span>
                      </th>
                      <td className="px-5 py-3.5 text-body-sm text-fg">
                        <Link
                          href={`/admin/users/${p.hostId}`}
                          className="underline-offset-4 hover:text-brand hover:underline"
                        >
                          {userMap[p.hostId]?.displayName}
                        </Link>
                      </td>
                      <td className="px-5 py-3.5">
                        <PayoutStatusBadge status={p.status} size="sm" />
                      </td>
                      <td className="px-5 py-3.5 text-right text-body font-medium text-fg tnum">
                        {formatMoney(p.amountMinor, p.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* ------------------------------------------ payment exceptions */}
          <Card>
            <CardHeader
              title="Payment exceptions"
              description="Failures, disputes and partial refunds"
            />
            <div className="px-5 pb-5">
              {failedPayments.length === 0 && refunded.length === 0 ? (
                <p className="text-body text-fg-muted">
                  No payment exceptions. Every transaction settled cleanly.
                </p>
              ) : (
                <ul className="space-y-3">
                  {[...failedPayments, ...refunded].slice(0, 8).map((b) => (
                    <li
                      key={b.id}
                      className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-3 last:border-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/admin/bookings/${b.ref}`}
                          className="block text-body font-medium text-fg hover:text-brand tnum"
                        >
                          {b.ref}
                        </Link>
                        <p className="truncate text-body-sm text-fg-muted">
                          {userMap[b.guestId]?.displayName} · {propertyMap[b.propertyId]?.title}
                        </p>
                        {b.cancellationReason && (
                          <p className="truncate text-body-sm text-fg-subtle">{b.cancellationReason}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-body-sm text-fg tnum">
                          {b.refundMinor
                            ? `${formatMoney(b.refundMinor, b.currency)} refunded`
                            : formatMoney(b.totalMinor, b.currency)}
                        </span>
                        <PaymentStatusBadge status={b.paymentStatus} size="sm" />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>

        {/* ------------------------------------------------ reconciliation */}
        <Card>
          <CardHeader
            title="Reconciliation"
            description="Our ledger against the payment provider, checked nightly"
          />
          <div className="grid gap-px border-t border-border-subtle bg-border-subtle sm:grid-cols-4">
            {[
              { label: "Collected from guests", value: summary.gmvMinor, tone: "text-fg" },
              { label: "Owed to hosts", value: summary.hostLiabilityMinor, tone: "text-warning-fg" },
              { label: "Platform revenue", value: summary.revenueMinor, tone: "text-success-fg" },
              { label: "Refunded to guests", value: summary.refundedMinor, tone: "text-fg-muted" },
            ].map((row) => (
              <div key={row.label} className="bg-surface p-5">
                <p className="text-body-sm text-fg-muted">{row.label}</p>
                <p className={`mt-1 text-h2 tnum ${row.tone}`}>
                  {formatMoney(row.value, "NGN", { compact: true })}
                </p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle p-4">
            {/*
              * Was: a claim that the ledger had been checked at 02:00, beside a
              * button that did nothing. Neither was true — no job runs at
              * 02:00, and the button had no handler. The reconciliation page
              * checks every unsettled payment against Paystack live, so this
              * now points at the thing that actually does the work.
              */}
            <p className="flex items-center gap-2 text-body-sm text-fg-muted">
              <Banknote className="size-4" aria-hidden />
              Payments the provider confirms but we have not settled are listed on the
              reconciliation page, checked live each time it loads.
            </p>
            <Button size="sm" variant="secondary" asChild>
              <Link href="/admin/finance/reconcile">Open reconciliation</Link>
            </Button>
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}

import Link from "next/link";
import type { Metadata } from "next";
import { AlertTriangle, Banknote, Building2, Info, ShieldCheck } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { PayoutStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { StatTile } from "@/components/ui/stat-tile";
import { formatDate, formatMoney } from "@/lib/format";
import { getMyEarnings, getMyPayouts } from "@/server/queries/finance";
import { getBookingById, getMyReservations } from "@/server/queries/bookings";
import { getMyPropertyMap, getPropertyById } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Payouts", robots: { index: false, follow: false } };

export default async function HostPayoutsPage() {
  const host = await requireMyProfile();

  const propertyMap = await getMyPropertyMap();
  // Keyed once rather than fetched per row: a payout lists many bookings.
  const bookingMap = Object.fromEntries(
    (await getMyReservations()).map((booking) => [booking.id, booking]),
  );
  const payouts = await getMyPayouts();
  const earnings = await getMyEarnings();

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Payouts"
      subtitle="Transfers to your bank account, and what each one covers."
      backHref="/host/earnings"
      actions={
        <Button variant="secondary" asChild>
          <Link href="/host/settings/payout">Payout settings</Link>
        </Button>
      }
    >
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <StatTile
            label="Paid out all time"
            value={formatMoney(earnings.paidOutMinor, earnings.currency, { compact: true })}
            icon={Banknote}
            tone="success"
          />
          <StatTile
            label="Scheduled"
            value={formatMoney(earnings.pendingPayoutMinor, earnings.currency, { compact: true })}
            icon={ShieldCheck}
            tone="brand"
            sublabel="Releases 24h after each check-in"
          />
          <StatTile
            label="On hold"
            value={formatMoney(earnings.onHoldMinor, earnings.currency, { compact: true })}
            icon={AlertTriangle}
            tone={earnings.onHoldMinor > 0 ? "warning" : "neutral"}
            sublabel={earnings.onHoldMinor > 0 ? "Open claim under review" : "Nothing held"}
          />
        </div>

        <Alert tone="info" icon={Info} title="When payouts are released">
          A payout becomes eligible 24 hours after the guest checks in — that window is what lets us
          step in if a property is badly misrepresented. Eligible amounts are batched into your next
          scheduled transfer. Your first payout as a new host is held for 7 days.
        </Alert>

        {payouts.length === 0 ? (
          <EmptyState
            icon={Banknote}
            title="No payouts yet"
            description="Once your first guest checks in, your earnings appear here with a scheduled transfer date."
            primaryAction={{ label: "Set up payout details", href: "/host/settings/payout" }}
          />
        ) : (
          <Card>
            <CardHeader
              title="All payouts"
              description={`${payouts.length} transfers`}
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left">
                <caption className="sr-only">Payout history</caption>
                <thead className="border-y border-border-subtle bg-bg-subtle">
                  <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                    <th scope="col" className="px-5 py-3 font-semibold">Reference</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Period</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Destination</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Status</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {payouts.map((p) => (
                    <tr key={p.id} className="align-top">
                      <th scope="row" className="px-5 py-4 font-normal">
                        <span className="block text-body font-semibold text-fg tnum">{p.reference}</span>
                        <span className="block text-body-sm text-fg-muted">
                          {p.bookingIds.length} booking{p.bookingIds.length === 1 ? "" : "s"}
                        </span>
                        <ul className="mt-1.5 space-y-0.5">
                          {p.bookingIds.map((id) => {
                            const b = bookingMap[id];
                            if (!b) return null;
                            return (
                              <li key={id} className="text-body-sm text-fg-subtle">
                                <Link
                                  href={`/host/reservations/${b.ref}`}
                                  className="underline-offset-4 hover:text-fg hover:underline"
                                >
                                  {b.ref}
                                </Link>{" "}
                                · {propertyMap[b.propertyId]?.city}
                              </li>
                            );
                          })}
                        </ul>
                      </th>

                      <td className="px-5 py-4 text-body-sm text-fg-muted tnum">
                        {formatDate(p.periodStart, "en-GB", "short")} –{" "}
                        {formatDate(p.periodEnd, "en-GB")}
                        <span className="mt-1 block text-fg-subtle">
                          {p.paidAt
                            ? `Paid ${formatDate(p.paidAt.slice(0, 10), "en-GB")}`
                            : `Due ${formatDate(p.scheduledFor.slice(0, 10), "en-GB")}`}
                        </span>
                      </td>

                      <td className="px-5 py-4 text-body-sm text-fg">
                        <span className="flex items-center gap-1.5">
                          <Building2 className="size-3.5 shrink-0 text-fg-muted" aria-hidden />
                          {p.bankName}
                        </span>
                        <span className="block text-fg-muted tnum">••••{p.accountLast4}</span>
                      </td>

                      <td className="px-5 py-4">
                        <PayoutStatusBadge status={p.status} size="sm" />
                        {p.holdReason && (
                          <p className="mt-2 max-w-xs text-body-sm text-warning-fg">{p.holdReason}</p>
                        )}
                        {p.failureMessage && (
                          <p className="mt-2 max-w-xs text-body-sm text-danger-fg">{p.failureMessage}</p>
                        )}
                      </td>

                      <td className="px-5 py-4 text-right">
                        <span className="text-body font-semibold text-fg tnum">
                          {formatMoney(p.amountMinor, p.currency)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}

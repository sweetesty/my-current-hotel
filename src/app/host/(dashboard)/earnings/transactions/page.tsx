import Link from "next/link";
import type { Metadata } from "next";
import { Download, Receipt } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getMyTransactions } from "@/server/queries/finance";
import { getBookingById, getMyReservations } from "@/server/queries/bookings";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Transactions", robots: { index: false, follow: false } };

const TYPE_META: Record<string, { label: string; tone: "success" | "neutral" | "warning" | "danger" | "brand" }> = {
  booking_revenue: { label: "Booking", tone: "success" },
  commission: { label: "Commission", tone: "neutral" },
  payout: { label: "Payout", tone: "brand" },
  refund: { label: "Refund", tone: "warning" },
  adjustment: { label: "Adjustment", tone: "neutral" },
  chargeback: { label: "Chargeback", tone: "danger" },
};

export default async function HostTransactionsPage() {
  const host = await requireMyProfile();

  // Keyed once rather than fetched per row: a payout lists many bookings.
  const bookingMap = Object.fromEntries(
    (await getMyReservations()).map((booking) => [booking.id, booking]),
  );
  const transactions = await getMyTransactions();
  const currency = transactions[0]?.currency ?? "NGN";

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Transaction history"
      subtitle="Every credit and debit against your account, with a running balance."
      backHref="/host/earnings"
      actions={
        <Button variant="secondary" leadingIcon={<Download aria-hidden />} asChild>
          <Link href="/host/earnings/statements">Download statement</Link>
        </Button>
      }
    >
      {transactions.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No transactions yet"
          description="Bookings, commission and payouts all appear here as soon as your first reservation is confirmed."
          primaryAction={{ label: "Back to earnings", href: "/host/earnings" }}
        />
      ) : (
        <Card>
          <CardHeader
            title="All transactions"
            description={`${transactions.length} entries · balance ${formatMoney(transactions[0]!.balanceAfterMinor, currency)}`}
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <caption className="sr-only">Transaction history with running balance</caption>
              <thead className="border-y border-border-subtle bg-bg-subtle">
                <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                  <th scope="col" className="px-5 py-3 font-semibold">Date</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Type</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Description</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">Amount</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {transactions.map((t) => {
                  const meta = TYPE_META[t.type]!;
                  const booking = t.bookingId ? bookingMap[t.bookingId] : undefined;
                  return (
                    <tr key={t.id}>
                      <td className="whitespace-nowrap px-5 py-3.5 text-body-sm text-fg-muted tnum">
                        {formatDate(t.createdAt.slice(0, 10), "en-GB")}
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge tone={meta.tone} size="sm">{meta.label}</Badge>
                      </td>
                      <td className="px-5 py-3.5 text-body-sm text-fg">
                        {booking ? (
                          <Link
                            href={`/host/reservations/${booking.ref}`}
                            className="underline-offset-4 hover:text-brand hover:underline"
                          >
                            {t.description}
                          </Link>
                        ) : (
                          t.description
                        )}
                      </td>
                      <td
                        className={cn(
                          "whitespace-nowrap px-5 py-3.5 text-right text-body font-medium tnum",
                          t.direction === "credit" ? "text-success-fg" : "text-fg",
                        )}
                      >
                        {t.direction === "credit" ? "+" : "−"}
                        {formatMoney(t.amountMinor, t.currency)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-right text-body-sm text-fg-muted tnum">
                        {formatMoney(t.balanceAfterMinor, t.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </DashboardShell>
  );
}

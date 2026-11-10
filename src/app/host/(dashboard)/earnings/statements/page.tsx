import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, Download, FileText } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { formatMoney } from "@/lib/format";
import { getMyReservations } from "@/server/queries/bookings";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Statements", robots: { index: false, follow: false } };

/**
 * Monthly earnings statements.
 *
 * Grouped by CHECK-OUT month, not by booking date. That is when the stay is
 * earned and when the payout lands, so it is the month a host's accountant
 * will expect the income in — grouping by booking date puts a December
 * reservation for a March stay in the wrong tax year.
 */
export default async function StatementsPage() {
  const host = await requireMyProfile();

  const earned = (await getMyReservations()).filter(
    (b) => b.status === "completed" || b.status === "in_stay",
  );

  const byMonth = new Map<
    string,
    { month: string; currency: string; bookings: number; nights: number; grossMinor: number; payoutMinor: number }
  >();

  for (const b of earned) {
    const key = b.checkOut.slice(0, 7); // YYYY-MM
    const entry = byMonth.get(key) ?? {
      month: key,
      currency: b.currency,
      bookings: 0,
      nights: 0,
      grossMinor: 0,
      payoutMinor: 0,
    };
    entry.bookings += 1;
    entry.nights += b.nights;
    entry.grossMinor += b.totalMinor;
    entry.payoutMinor += b.hostPayoutMinor;
    byMonth.set(key, entry);
  }

  const months = [...byMonth.values()].sort((a, b) => b.month.localeCompare(a.month));

  const label = (ym: string) =>
    new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Statements"
      subtitle="Monthly summaries for your records and your accountant."
      actions={
        <Button size="sm" variant="secondary" leadingIcon={<Download aria-hidden />} asChild>
          <Link href="/host/reservations/export">Export all as CSV</Link>
        </Button>
      }
    >
      <div className="space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href="/host/earnings">Back to earnings</Link>
        </Button>

        <Alert tone="info" title="Grouped by check-out month">
          A stay is earned when the guest checks out, and that is when the payout is released — so
          a booking made in December for a March stay belongs to March. This is also how the
          figures will reconcile against your bank statements.
        </Alert>

        {months.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No statements yet"
            description="A statement appears here once your first guest checks out."
            primaryAction={{ label: "Your listings", href: "/host/listings" }}
          />
        ) : (
          <Card>
            <CardHeader title={`${months.length} month${months.length === 1 ? "" : "s"}`} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left">
                <caption className="sr-only">Monthly earnings statements</caption>
                <thead className="border-y border-border-subtle bg-bg-subtle">
                  <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                    <th scope="col" className="px-5 py-3 font-semibold">Month</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Stays</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Nights</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Guests paid</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">You earned</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">
                      <span className="sr-only">Download</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {months.map((m) => (
                    <tr key={m.month}>
                      <th scope="row" className="px-5 py-4 text-body-sm font-medium text-fg">
                        {label(m.month)}
                      </th>
                      <td className="px-5 py-4 text-right text-body-sm text-fg-muted tnum">{m.bookings}</td>
                      <td className="px-5 py-4 text-right text-body-sm text-fg-muted tnum">{m.nights}</td>
                      <td className="px-5 py-4 text-right text-body-sm text-fg-muted tnum">
                        {formatMoney(m.grossMinor, m.currency as "NGN")}
                      </td>
                      <td className="px-5 py-4 text-right text-body-sm font-semibold text-fg tnum">
                        {formatMoney(m.payoutMinor, m.currency as "NGN")}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button size="sm" variant="ghost" leadingIcon={<Download aria-hidden />} asChild>
                          <Link
                            href={`/host/reservations/export?from=${m.month}-01&to=${m.month}-31`}
                          >
                            CSV
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        <Card>
          <div className="flex items-start gap-3 p-5">
            <FileText className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
            <p className="text-body-sm text-fg-muted">
              These are summaries, not tax documents. Your obligations depend on where you and the
              property are — we report what we are legally required to report in each market, and
              we do not give tax advice.
            </p>
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}

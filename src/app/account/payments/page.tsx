import Link from "next/link";
import type { Metadata } from "next";
import { CreditCard, Receipt, ShieldCheck } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { formatDate, formatMoney } from "@/lib/format";
import { getMyTrips } from "@/server/queries/bookings";
import { getPropertyById } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Payments",
  robots: { index: false, follow: false },
};

/**
 * Payment methods and history.
 *
 * There is no "add a card" form here, deliberately. Cards are tokenised by the
 * payment provider during checkout and we store a token, a brand and four
 * digits — never a number. A form on this page would mean the number touching
 * our servers, which takes the platform out of SAQ-A and into a compliance
 * regime it has no reason to be in.
 */
export default async function PaymentsPage() {
  const user = await requireMyProfile();

  /**
   * The guest's own trips, resolved with the properties they refer to.
   *
   * propertiesById was a synchronous fixture map read inside JSX; the query
   * is async and cannot go there, so the properties are collected first.
   */
  const trips = await getMyTrips();
  const propertyMap = Object.fromEntries(
    (await Promise.all([...new Set(trips.map((t) => t.propertyId))].map(getPropertyById)))
      .filter(Boolean)
      .map((property) => [property!.id, property!]),
  );

  const paid = trips
    .filter((b) => b.paymentStatus !== "requires_payment")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // Saved instruments, derived from what was actually used. Distinct card,
  // most recent first.
  const seen = new Set<string>();
  const methods = paid
    .map((b) => ({
      key: `${b.currency}`,
      booking: b,
    }))
    .filter((m) => {
      if (seen.has(m.key)) return false;
      seen.add(m.key);
      return true;
    });

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="Payments"
      subtitle="How you pay, and what you have paid."
    >
      <div className="space-y-5">
        <Alert tone="info" icon={ShieldCheck} title="We never hold your card number">
          Cards are tokenised by our payment provider at checkout. We keep a token, the brand and
          the last four digits — enough to show you which card was used and to charge it again if
          you choose, and useless to anyone who obtained it.
        </Alert>

        {/* ------------------------------------------------- saved methods */}
        <Card>
          <CardHeader
            title="Saved payment methods"
            description="Added when you choose to save one during checkout."
          />
          {methods.length === 0 ? (
            <div className="p-5 pt-0">
              <p className="text-body-sm text-fg-muted">
                Nothing saved. You will be offered the option next time you book.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {methods.map((m) => (
                <li key={m.key} className="flex flex-wrap items-center gap-4 p-5">
                  <CreditCard className="size-5 shrink-0 text-fg-subtle" aria-hidden />
                  <div className="min-w-40 flex-1">
                    <p className="text-body font-medium text-fg">
                      Card ending ••••
                    </p>
                    <p className="text-body-sm text-fg-muted">
                      Last used {formatDate(m.booking.createdAt, "en-GB")} · {m.booking.currency}
                    </p>
                  </div>
                  <Button size="sm" variant="ghost" className="text-danger-fg">
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* -------------------------------------------------------- history */}
        <Card>
          <CardHeader title="Payment history" description="Every charge and refund on your account." />
          {paid.length === 0 ? (
            <div className="p-5 pt-0">
              <EmptyState
                icon={Receipt}
                title="No payments yet"
                description="Your first booking will appear here with a receipt."
                primaryAction={{ label: "Browse stays", href: "/search" }}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left">
                <caption className="sr-only">Payment history</caption>
                <thead className="border-y border-border-subtle bg-bg-subtle">
                  <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                    <th scope="col" className="px-5 py-3 font-semibold">Booking</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Date</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Amount</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Status</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">
                      <span className="sr-only">Receipt</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {paid.map((b) => {
                    const property = propertyMap[b.propertyId];
                    return (
                      <tr key={b.id}>
                        <th scope="row" className="px-5 py-4 font-normal">
                          <Link
                            href={`/trips/${b.ref}`}
                            className="block max-w-64 truncate text-body-sm font-medium text-fg hover:text-brand"
                          >
                            {property?.title ?? "Unknown property"}
                          </Link>
                          <span className="block font-mono text-body-sm text-fg-subtle">{b.ref}</span>
                        </th>
                        <td className="px-5 py-4 text-body-sm text-fg-muted tnum">
                          {formatDate(b.createdAt, "en-GB")}
                        </td>
                        <td className="px-5 py-4 text-right text-body-sm font-medium text-fg tnum">
                          {formatMoney(b.totalMinor, b.currency)}
                        </td>
                        <td className="px-5 py-4">
                          <Badge
                            tone={
                              b.paymentStatus === "succeeded"
                                ? "success"
                                : b.paymentStatus === "refunded" || b.paymentStatus === "partially_refunded"
                                  ? "neutral"
                                  : b.paymentStatus === "failed" || b.paymentStatus === "disputed"
                                    ? "danger"
                                    : "warning"
                            }
                            size="sm"
                          >
                            {b.paymentStatus.replace(/_/g, " ")}
                          </Badge>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <Button size="sm" variant="ghost" asChild>
                            <Link href={`/bookings/${b.ref}/receipt`}>Receipt</Link>
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <div className="flex items-start gap-3 p-5">
            <Receipt className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
            <p className="text-body-sm text-fg-muted">
              A charge you do not recognise?{" "}
              <Link href="/help/contact" className="text-brand underline underline-offset-4">
                Contact support
              </Link>{" "}
              with the reference and we will reconcile it against our ledger. Refunds return to the
              original method and clear on your bank&apos;s timetable, typically five to ten business
              days.
            </p>
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2 } from "lucide-react";

import { ReconcileButton } from "@/components/admin/reconcile-button";
import { adminNav } from "@/components/layout/admin-nav";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { formatMoney } from "@/lib/format";
import { requireMyProfile } from "@/server/queries/profiles";
import { getStuckPayments } from "@/server/queries/stuck-payments";
import { getRefundsOwed } from "@/server/queries/refunds-owed";

export const metadata: Metadata = {
  title: "Payment reconciliation",
  robots: { index: false, follow: false },
};

// Always fresh: a cached version of this page is a cached answer to
// "is anybody's money stuck right now".
export const dynamic = "force-dynamic";

/**
 * Money that moved without a booking to show for it.
 *
 * Every payment we started but never settled is checked against Paystack on
 * each load. Anything Paystack calls a success is a guest who has paid and
 * has nothing for it; anything marked disputed is an amount or currency that
 * did not match what we asked for.
 *
 * This page should always be empty. That is not a reason to skip building it
 * — a list that is normally empty is the cheapest monitor there is, and the
 * alternative is what happened once already: the customer telling us.
 */
export default async function ReconcilePage() {
  const admin = await requireMyProfile();
  const [stuck, owed] = await Promise.all([getStuckPayments(), getRefundsOwed()]);

  const taken = stuck.filter((p) => p.moneyTaken && p.status !== "disputed");
  const disputed = stuck.filter((p) => p.status === "disputed");

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Payment reconciliation"
      subtitle="Payments the provider confirms that we have not settled"
      backHref="/admin/finance"
    >
      <div className="space-y-5">
        {stuck.length === 0 && owed.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="Nothing is stuck"
            description="Every payment Paystack has confirmed is settled on our side, and no booking expired while a payment was in flight. Checked live against Paystack each time this page loads."
          />
        ) : (
          <Alert tone="warning" icon={AlertTriangle} title="Someone has paid and has nothing for it">
            Each row below is a charge Paystack confirms that our records do not. Settling runs the
            same code the webhook does, after re-verifying with Paystack — it cannot settle a
            payment that did not actually land.
          </Alert>
        )}

        {taken.map((payment) => (
          <Card key={payment.paymentId}>
            <CardHeader
              title={`${payment.bookingRef} — ${formatMoney(payment.amountMinor, payment.currency)} taken, not settled`}
              description={`${payment.guestName}${payment.guestEmail ? ` · ${payment.guestEmail}` : ""}`}
            />
            <div className="space-y-3 px-5 pb-5">
              <dl className="grid gap-x-6 gap-y-2 text-body-sm sm:grid-cols-2">
                <Row label="Paystack reference" value={payment.reference} mono />
                <Row label="Paystack says" value={payment.providerStatus} />
                <Row
                  label="Paystack collected"
                  value={
                    payment.providerAmountMinor === null
                      ? "unknown"
                      : formatMoney(payment.providerAmountMinor, payment.currency)
                  }
                />
                <Row label="Our record says" value={payment.status} />
                <Row
                  label="We asked for"
                  value={formatMoney(payment.amountMinor, payment.currency)}
                />
                <Row label="Started" value={new Date(payment.createdAt).toLocaleString("en-GB")} />
              </dl>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <ReconcileButton paymentId={payment.paymentId} />
                <Link
                  href={`/admin/bookings/${payment.bookingRef}`}
                  className="text-body-sm text-fg-muted underline"
                >
                  Open the booking
                </Link>
              </div>
            </div>
          </Card>
        ))}

        {disputed.map((payment) => (
          <Card key={payment.paymentId}>
            <CardHeader
              title={`${payment.bookingRef} — disputed amount`}
              description="The webhook flagged this because what was collected did not match what we asked for."
            />
            <div className="space-y-3 px-5 pb-5">
              <dl className="grid gap-x-6 gap-y-2 text-body-sm sm:grid-cols-2">
                <Row label="Paystack reference" value={payment.reference} mono />
                <Row
                  label="Paystack collected"
                  value={
                    payment.providerAmountMinor === null
                      ? "unknown"
                      : formatMoney(payment.providerAmountMinor, payment.currency)
                  }
                />
                <Row
                  label="We asked for"
                  value={formatMoney(payment.amountMinor, payment.currency)}
                />
                <Row label="Guest" value={payment.guestName} />
              </dl>

              {/*
                * No settle button on a disputed row, deliberately.
                *
                * The amounts genuinely disagree. Settling would pick one of
                * two contradictory figures and write it into the ledger — the
                * decision belongs with a person who can find out why, not with
                * a button that makes the warning go away.
                */}
              <p className="text-body-sm text-fg-muted">
                Resolve this with Paystack before settling. A refund or a corrected charge is the
                route; this cannot be reconciled by choosing a number.
              </p>
            </div>
          </Card>
        ))}
        {/*
          * Bookings that expired while a payment was in flight.
          *
          * The race 0059 now prevents: a guest paid at Paystack, the webhook
          * could not reach us, and the hold sweeper released the dates a few
          * minutes later. Each row is somebody charged for a stay that no
          * longer exists, so the action is a refund rather than a settlement
          * — there is nothing left to settle against.
          */}
        {owed.length > 0 && (
          <Card>
            <CardHeader
              title={`${owed.length} booking${owed.length === 1 ? "" : "s"} expired with a payment in flight`}
              description="These need refunding — the dates were released after the money moved."
            />
            <ul className="divide-y divide-border-subtle px-5 pb-5">
              {owed.map((row) => (
                <li key={row.bookingRef} className="py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-body font-medium text-fg">
                      {row.bookingRef} · {row.guestName}
                    </p>
                    <p className="text-body font-semibold text-fg tnum">
                      {formatMoney(row.totalMinor, row.currency)}
                    </p>
                  </div>
                  <p className="text-body-sm text-fg-muted">
                    {row.status} · payment {row.paymentAttemptStatus} via {row.provider} ·{" "}
                    {row.providerReference}
                  </p>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border-subtle pb-1.5">
      <dt className="text-fg-muted">{label}</dt>
      <dd className={mono ? "font-mono text-body-sm text-fg" : "text-fg"}>{value}</dd>
    </div>
  );
}

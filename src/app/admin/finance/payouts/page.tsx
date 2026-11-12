import Link from "next/link";
import type { Metadata } from "next";
import { AlertTriangle, ArrowLeft, Banknote, PauseCircle } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { formatDate, formatMoney } from "@/lib/format";
import type { PayoutStatus } from "@/lib/data/types";
import { getAllPayouts, getAllUsers } from "@/server/queries/admin";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Payouts", robots: { index: false, follow: false } };

const STATUS_TONE: Record<PayoutStatus, "success" | "danger" | "warning" | "neutral" | "brand"> = {
  scheduled: "neutral",
  on_hold: "warning",
  processing: "brand",
  paid: "success",
  failed: "danger",
  reversed: "danger",
};

const FILTERS = [
  { key: "all", label: "All" },
  { key: "scheduled", label: "Scheduled" },
  { key: "on_hold", label: "On hold" },
  { key: "processing", label: "Processing" },
  { key: "paid", label: "Paid" },
  { key: "failed", label: "Failed" },
] as const;

type Props = { searchParams: Promise<{ status?: string }> };

/**
 * Money leaving the platform.
 *
 * Payouts are never released automatically on booking — they schedule for 24
 * hours after check-in, and an open dispute puts them straight on hold. That
 * delay is the only window in which a guest who arrives to find the listing
 * was a fiction can be made whole, so this page leads with what is HELD rather
 * than with what has been paid.
 */
export default async function AdminPayoutsPage({ searchParams }: Props) {
  const { status } = await searchParams;
  const admin = await requireMyProfile();
  const activeKey = status ?? "all";

  const [payouts, users] = await Promise.all([getAllPayouts(), getAllUsers(500)]);
  const userMap = Object.fromEntries(users.map((x) => [x.id, x]));

  const list = [...payouts]
    .filter((p) => activeKey === "all" || p.status === activeKey)
    .sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor));

  const sum = (s: PayoutStatus) =>
    payouts.filter((p) => p.status === s).reduce((n, p) => n + p.amountMinor, 0);

  const held = payouts.filter((p) => p.status === "on_hold");
  const failed = payouts.filter((p) => p.status === "failed");

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Payouts"
      subtitle={`${payouts.length} payout runs · ${formatMoney(sum("scheduled"), "NGN")} scheduled`}
    >
      <div className="space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href="/admin/finance">Back to finance</Link>
        </Button>

        {held.length > 0 && (
          <Alert tone="warning" icon={PauseCircle} title={`${held.length} payout${held.length === 1 ? "" : "s"} on hold`}>
            Held automatically because a dispute is open on a covered booking. Resolve the dispute
            to release — do not override unless the claim has been withdrawn in writing.
          </Alert>
        )}

        {failed.length > 0 && (
          <Alert tone="danger" icon={AlertTriangle} title={`${failed.length} failed transfer${failed.length === 1 ? "" : "s"}`}>
            The host's bank rejected these. They need corrected account details before a retry.
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Scheduled" value={formatMoney(sum("scheduled"), "NGN")} hint={`${payouts.filter((p) => p.status === "scheduled").length} runs`} />
          <Stat label="On hold" value={formatMoney(sum("on_hold"), "NGN")} hint={`${held.length} runs`} />
          <Stat label="Processing" value={formatMoney(sum("processing"), "NGN")} hint={`${payouts.filter((p) => p.status === "processing").length} runs`} />
          <Stat label="Paid out" value={formatMoney(sum("paid"), "NGN")} hint={`${payouts.filter((p) => p.status === "paid").length} runs`} />
        </div>

        <Card>
          <div className="flex flex-wrap gap-1.5 p-4">
            {FILTERS.map((f) => (
              <Link
                key={f.key}
                href={f.key === "all" ? "/admin/finance/payouts" : `/admin/finance/payouts?status=${f.key}`}
                aria-current={f.key === activeKey ? "page" : undefined}
                className={
                  f.key === activeKey
                    ? "rounded-full bg-brand px-3.5 py-1.5 text-body-sm font-medium text-brand-fg"
                    : "rounded-full bg-bg-muted px-3.5 py-1.5 text-body-sm font-medium text-fg-muted transition-colors hover:text-fg"
                }
              >
                {f.label}
              </Link>
            ))}
          </div>
        </Card>

        {list.length === 0 ? (
          <EmptyState
            icon={Banknote}
            title="No payouts in this view"
            description="Nothing matches that status right now."
            primaryAction={{ label: "Show all", href: "/admin/finance/payouts" }}
          />
        ) : (
          <Card>
            <CardHeader title={`${list.length} payout${list.length === 1 ? "" : "s"}`} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-left">
                <caption className="sr-only">Host payouts</caption>
                <thead className="border-y border-border-subtle bg-bg-subtle">
                  <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                    <th scope="col" className="px-5 py-3 font-semibold">Reference</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Host</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Destination</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Scheduled</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Amount</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {list.map((p) => {
                    const host = userMap[p.hostId];
                    return (
                      <tr key={p.id}>
                        <th scope="row" className="px-5 py-4 font-normal">
                          <span className="font-mono text-body-sm font-semibold text-fg">{p.reference}</span>
                          <span className="block text-body-sm text-fg-subtle">
                            {p.bookingIds.length} booking{p.bookingIds.length === 1 ? "" : "s"} ·{" "}
                            {formatDate(p.periodStart, "en-GB")} – {formatDate(p.periodEnd, "en-GB")}
                          </span>
                        </th>
                        <td className="px-5 py-4">
                          {host ? (
                            <Link href={`/admin/users/${host.id}`} className="text-body-sm text-fg hover:text-brand">
                              {host.displayName}
                            </Link>
                          ) : (
                            <span className="text-body-sm text-fg-subtle">Unknown</span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-body-sm text-fg-muted">
                          {p.bankName}
                          <span className="block text-fg-subtle tnum">•••• {p.accountLast4}</span>
                        </td>
                        <td className="px-5 py-4 text-body-sm text-fg-muted tnum">
                          {formatDate(p.scheduledFor, "en-GB")}
                          {p.paidAt && (
                            <span className="block text-fg-subtle">Paid {formatDate(p.paidAt, "en-GB")}</span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-right text-body-sm font-medium text-fg tnum">
                          {formatMoney(p.amountMinor, p.currency)}
                        </td>
                        <td className="px-5 py-4">
                          <Badge tone={STATUS_TONE[p.status]} size="sm">
                            {p.status.replace("_", " ")}
                          </Badge>
                          {p.holdReason && (
                            <span className="mt-1 block max-w-56 text-body-sm text-fg-subtle">{p.holdReason}</span>
                          )}
                          {p.failureMessage && (
                            <span className="mt-1 block max-w-56 text-body-sm text-danger-fg">{p.failureMessage}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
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

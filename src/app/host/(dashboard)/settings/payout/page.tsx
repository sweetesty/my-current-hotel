import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, Clock, Landmark, ShieldCheck } from "lucide-react";

import { PayoutAccountForm } from "@/components/host/payout-account";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { formatDate, formatMoney } from "@/lib/format";
import { getMyPayouts } from "@/server/queries/finance";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Payout account",
  robots: { index: false, follow: false },
};

/**
 * Where the money goes.
 *
 * The account number is never rendered — only the bank, the last four digits
 * and the name it is held in. We do not store the full number either; the
 * payment provider holds it and returns a recipient token. There is nothing on
 * this page that is reusable if the page itself leaked.
 */
export default async function PayoutSettingsPage() {
  const host = await requireMyProfile();
  const payouts = await getMyPayouts();
  const latest = payouts[0];

  const verified = host.identityStatus === "verified";

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Payout account"
      subtitle="Where your earnings are sent."
    >
      <div className="max-w-2xl space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href="/host/settings">Back to settings</Link>
        </Button>

        {!verified && (
          <Alert tone="warning" icon={ShieldCheck} title="Identity verification required first">
            Payouts cannot be released until your identity is verified and the name on it matches
            the name on this account. Submit ID from{" "}
            <Link href="/account/security" className="underline underline-offset-4">
              account settings
            </Link>
            .
          </Alert>
        )}

        {/* ------------------------------------------------ current account */}
        {latest ? (
          <Card>
            <CardHeader title="Current account" />
            <div className="flex flex-wrap items-center gap-4 p-5 pt-0">
              <Landmark className="size-5 shrink-0 text-fg-subtle" aria-hidden />
              <div className="min-w-40 flex-1">
                <p className="text-body font-medium text-fg">{latest.bankName}</p>
                <p className="text-body-sm text-fg-muted tnum">•••• {latest.accountLast4}</p>
              </div>
              <Badge tone={verified ? "success" : "warning"} size="sm">
                {verified ? "Verified" : "Awaiting verification"}
              </Badge>
            </div>
          </Card>
        ) : (
          <Alert tone="info" title="No payout account yet">
            Add one below. Earnings accrue in the meantime — nothing is lost, it simply cannot be
            sent anywhere yet.
          </Alert>
        )}

        {/* --------------------------------------------------- change account */}
        <Card>
          <CardHeader
            title={latest ? "Change account" : "Add an account"}
            description="Must be in your own name. We check this against your verified identity."
          />
          <div className="p-5 pt-0">
            <PayoutAccountForm hasExisting={Boolean(latest)} />
          </div>
        </Card>

        {/* ------------------------------------------------------- schedule */}
        <Card>
          <CardHeader title="When you are paid" />
          <div className="space-y-3 p-5 pt-0">
            <div className="flex items-start gap-3">
              <Clock className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
              <div className="text-body-sm text-fg-muted">
                <p>
                  Payouts release <strong className="text-fg">24 hours after check-in</strong>, not
                  when the guest books.
                </p>
                <p className="mt-1">
                  That delay is what lets us refund a guest who arrives to find the listing was not
                  what was described — and it is the same protection that makes guests willing to
                  book a property they have never seen.
                </p>
                <p className="mt-1">
                  An open dispute holds any payout covering that booking until it is resolved.
                </p>
              </div>
            </div>
          </div>
        </Card>

        {payouts.length > 0 && (
          <Card>
            <CardHeader title="Recent payouts" />
            <ul className="divide-y divide-border-subtle">
              {payouts.slice(0, 5).map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-4 p-5">
                  <div className="min-w-40 flex-1">
                    <p className="font-mono text-body-sm font-medium text-fg">{p.reference}</p>
                    <p className="text-body-sm text-fg-subtle">
                      {p.paidAt
                        ? `Paid ${formatDate(p.paidAt, "en-GB")}`
                        : `Scheduled ${formatDate(p.scheduledFor, "en-GB")}`}
                    </p>
                  </div>
                  <span className="text-body-sm font-medium text-fg tnum">
                    {formatMoney(p.amountMinor, p.currency)}
                  </span>
                  <Badge
                    tone={p.status === "paid" ? "success" : p.status === "failed" || p.status === "reversed" ? "danger" : p.status === "on_hold" ? "warning" : "neutral"}
                    size="sm"
                  >
                    {p.status.replace("_", " ")}
                  </Badge>
                </li>
              ))}
            </ul>
            <div className="border-t border-border-subtle p-5">
              <Button variant="secondary" size="sm" asChild>
                <Link href="/host/earnings">All earnings</Link>
              </Button>
            </div>
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft, Info, TrendingUp } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { formatMoney } from "@/lib/format";
import { getPropertyById, getPublishedProperties } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

type Props = { params: Promise<{ propertyId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { propertyId } = await params;
  const property = await getPropertyById(propertyId);
  return {
    title: property ? `Pricing · ${property.title}` : "Not found",
    robots: { index: false, follow: false },
  };
}

/**
 * Per-listing pricing.
 *
 * Shows what the GUEST pays next to what the host receives, for every unit.
 * Hosts consistently under-price because they set a nightly rate and forget
 * the cleaning fee and commission exist — showing only one of the three
 * numbers is how that happens.
 *
 * The comparison against local supply is computed from live listings in the
 * same city, not from a static benchmark, so it cannot quietly go stale.
 */
export default async function ListingPricingPage({ params }: Props) {
  const { propertyId } = await params;
  const property = await getPropertyById(propertyId);
  const host = await requireMyProfile();

  if (!property || property.hostId !== host.id) notFound();

  // Platform commission. Shown explicitly rather than folded silently into the
  // payout figure — a host who cannot see the rate cannot sanity-check it.
  const commissionBps = Number(process.env.PLATFORM_HOST_COMMISSION_BPS ?? 1200);
  const serviceFeeBps = Number(process.env.PLATFORM_GUEST_SERVICE_FEE_BPS ?? 700);

  const localRates = (await getPublishedProperties()).filter((p) => p.city === property.city && p.id !== property.id)
    .flatMap((p) => p.units.map((u) => u.baseNightlyMinor))
    .sort((a, b) => a - b);

  const median = localRates.length
    ? localRates[Math.floor(localRates.length / 2)]!
    : null;

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Pricing"
      subtitle={property.title}
    >
      <div className="space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href={`/host/listings/${property.id}`}>Back to listing</Link>
        </Button>

        <Alert tone="info" icon={Info} title="How the money splits">
          The guest pays your nightly rate plus a {(serviceFeeBps / 100).toFixed(1)}% service fee.
          We deduct {(commissionBps / 100).toFixed(1)}% commission from your side. Both rates are
          fixed at the moment a guest books — changing them here never affects an existing
          reservation.
        </Alert>

        {median && (
          <Card>
            <div className="flex flex-wrap items-center gap-3 p-5">
              <TrendingUp className="size-5 shrink-0 text-fg-subtle" aria-hidden />
              <p className="min-w-48 flex-1 text-body-sm text-fg-muted">
                Median nightly rate across {localRates.length} other unit
                {localRates.length === 1 ? "" : "s"} in {property.city}
              </p>
              <span className="text-h4 text-fg tnum">
                {formatMoney(median, property.currency)}
              </span>
            </div>
          </Card>
        )}

        {property.units.map((unit) => {
          const base = unit.baseNightlyMinor;
          const serviceFee = Math.round(base * (serviceFeeBps / 10_000));
          const commission = Math.round(base * (commissionBps / 10_000));
          const guestPays = base + serviceFee;
          const youGet = base - commission;

          const vsMedian = median ? Math.round(((base - median) / median) * 100) : null;

          return (
            <Card key={unit.id}>
              <CardHeader
                title={unit.name}
                description={`${unit.instanceCount} room${unit.instanceCount === 1 ? "" : "s"} of this type · sleeps ${unit.maxOccupancy}`}
              />

              <div className="grid gap-px bg-border-subtle sm:grid-cols-3">
                <Figure label="Guest pays, per night" value={formatMoney(guestPays, property.currency)} note={`incl. ${formatMoney(serviceFee, property.currency)} service fee`} />
                <Figure label="Your nightly rate" value={formatMoney(base, property.currency)} note={vsMedian === null ? undefined : `${vsMedian > 0 ? "+" : ""}${vsMedian}% vs local median`} />
                <Figure label="You receive" value={formatMoney(youGet, property.currency)} note={`after ${formatMoney(commission, property.currency)} commission`} strong />
              </div>

              <dl className="divide-y divide-border-subtle border-t border-border-subtle">
                <Row label="Weekend rate" value={unit.weekendNightlyMinor ? formatMoney(unit.weekendNightlyMinor, property.currency) : "Same as weekday"} />
                <Row label="Cleaning fee" value={unit.cleaningFeeMinor ? formatMoney(unit.cleaningFeeMinor, property.currency) : "None"} />
                <Row
                  label="Extra guest fee"
                  value={
                    unit.extraGuestFeeMinor
                      ? `${formatMoney(unit.extraGuestFeeMinor, property.currency)} after ${unit.extraGuestAfter ?? 1} guest${(unit.extraGuestAfter ?? 1) === 1 ? "" : "s"}`
                      : "None"
                  }
                />
                <Row
                  label="Security deposit"
                  value={
                    unit.securityDepositMinor
                      ? `${formatMoney(unit.securityDepositMinor, property.currency)} — claimed against, never charged up front`
                      : "None"
                  }
                />
              </dl>

              <div className="flex flex-wrap gap-2 border-t border-border-subtle p-5">
                <Button size="sm" variant="secondary" asChild>
                  <Link href={`/host/listings/${property.id}`}>Edit rates</Link>
                </Button>
                <Button size="sm" variant="ghost" asChild>
                  <Link href="/host/calculator">Earnings calculator</Link>
                </Button>
              </div>
            </Card>
          );
        })}

        <Card>
          <CardHeader title="Cancellation policy" />
          <div className="flex flex-wrap items-center gap-3 p-5 pt-0">
            <Badge tone="neutral">{property.cancellationTier.replace(/_/g, " ")}</Badge>
            <p className="min-w-48 flex-1 text-body-sm text-fg-muted">
              A stricter policy protects your calendar; a looser one converts better. The policy in
              force for a booking is the one published when the guest booked.
            </p>
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}

function Figure({
  label,
  value,
  note,
  strong,
}: {
  label: string;
  value: string;
  note?: string;
  strong?: boolean;
}) {
  return (
    <div className={strong ? "bg-brand-subtle p-5" : "bg-surface p-5"}>
      <p className="text-caption uppercase tracking-wide text-fg-subtle">{label}</p>
      <p className="mt-1 text-h4 text-fg tnum">{value}</p>
      {note && <p className="text-body-sm text-fg-muted">{note}</p>}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
      <dt className="text-body-sm text-fg-muted">{label}</dt>
      <dd className="text-body-sm text-fg tnum">{value}</dd>
    </div>
  );
}

"use client";

import * as React from "react";
import Link from "next/link";
import { Info } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form";
import { formatMoney, type CurrencyCode } from "@/lib/format";

type Market = {
  city: string;
  countryCode: string;
  currency: string;
  medianMinor: number;
  sampleSize: number;
};

/**
 * Earnings estimator.
 *
 * Shows the figure AFTER commission, as the headline. A calculator that leads
 * with gross and buries the deduction sets up a host to feel misled by their
 * first payout, which costs far more than the sign-up it won.
 */
export function EarningsCalculator({
  markets,
  commissionBps,
}: {
  markets: Market[];
  commissionBps: number;
}) {
  const [cityIndex, setCityIndex] = React.useState(0);
  const [nightsPerMonth, setNightsPerMonth] = React.useState(15);
  const [rateAdjust, setRateAdjust] = React.useState(0); // percent vs median

  const market = markets[cityIndex];

  if (!market) {
    return (
      <Alert tone="info" title="No market data yet">
        We need published listings in a city before we can estimate from real rates. Rather than
        invent a number, we would rather show you nothing —{" "}
        <Link href="/host/onboarding" className="underline underline-offset-4">
          start a listing
        </Link>{" "}
        and we will price it with you.
      </Alert>
    );
  }

  const nightly = Math.round(market.medianMinor * (1 + rateAdjust / 100));
  const grossMonthly = nightly * nightsPerMonth;
  const commission = Math.round(grossMonthly * (commissionBps / 10_000));
  const netMonthly = grossMonthly - commission;
  const currency = market.currency as CurrencyCode;

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Your property" />
        <div className="grid gap-5 p-5 pt-0 sm:grid-cols-2">
          <Field label="Where is it?" htmlFor="city">
            <Select
              id="city"
              value={String(cityIndex)}
              onChange={(e) => setCityIndex(Number(e.target.value))}
            >
              {markets.map((m, i) => (
                <option key={m.city} value={i}>
                  {m.city}, {m.countryCode}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="Nights booked per month"
            htmlFor="nights"
            hint={`${nightsPerMonth} nights — about ${Math.round((nightsPerMonth / 30) * 100)}% occupancy`}
          >
            <input
              id="nights"
              type="range"
              min={1}
              max={30}
              value={nightsPerMonth}
              onChange={(e) => setNightsPerMonth(Number(e.target.value))}
              className="h-2 w-full cursor-pointer appearance-none rounded-full bg-bg-muted accent-brand"
            />
          </Field>

          <Field
            label="Your nightly rate"
            htmlFor="rate"
            hint={
              rateAdjust === 0
                ? "At the local median"
                : `${rateAdjust > 0 ? "+" : ""}${rateAdjust}% vs the local median`
            }
          >
            <input
              id="rate"
              type="range"
              min={-50}
              max={100}
              step={5}
              value={rateAdjust}
              onChange={(e) => setRateAdjust(Number(e.target.value))}
              className="h-2 w-full cursor-pointer appearance-none rounded-full bg-bg-muted accent-brand"
            />
          </Field>

          <div className="flex flex-col justify-end">
            <p className="text-caption uppercase tracking-wide text-fg-subtle">Your nightly rate</p>
            <p className="text-h4 text-fg tnum">{formatMoney(nightly, currency)}</p>
            <p className="text-body-sm text-fg-muted">
              Local median {formatMoney(market.medianMinor, currency)} across {market.sampleSize}{" "}
              unit{market.sampleSize === 1 ? "" : "s"}
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <div className="grid gap-px bg-border-subtle sm:grid-cols-3">
          <div className="bg-surface p-5">
            <p className="text-caption uppercase tracking-wide text-fg-subtle">Guests pay you</p>
            <p className="mt-1 text-h4 text-fg tnum">{formatMoney(grossMonthly, currency)}</p>
            <p className="text-body-sm text-fg-muted">per month</p>
          </div>
          <div className="bg-surface p-5">
            <p className="text-caption uppercase tracking-wide text-fg-subtle">Our commission</p>
            <p className="mt-1 text-h4 text-fg tnum">−{formatMoney(commission, currency)}</p>
            <p className="text-body-sm text-fg-muted">{(commissionBps / 100).toFixed(1)}%</p>
          </div>
          <div className="bg-brand-subtle p-5">
            <p className="text-caption uppercase tracking-wide text-fg-subtle">You keep</p>
            <p className="mt-1 text-h4 text-fg tnum">{formatMoney(netMonthly, currency)}</p>
            <p className="text-body-sm text-fg-muted">
              about {formatMoney(netMonthly * 12, currency)} a year
            </p>
          </div>
        </div>
      </Card>

      <Alert tone="info" icon={Info} title="What this does not include">
        <ul className="ml-5 list-disc space-y-1">
          <li>Cleaning between stays, which most hosts charge as a separate fee.</li>
          <li>Your own costs — utilities, linen, repairs, insurance, any management fee.</li>
          <li>Tax. What you owe depends on where you and the property are.</li>
          <li>
            Seasonality. Occupancy in a beach market in December is not occupancy in May, and this
            applies one flat figure to every month.
          </li>
        </ul>
      </Alert>

      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/host/onboarding">Start a listing</Link>
        </Button>
        <Button variant="secondary" asChild>
          <Link href="/help/hosting">How hosting works</Link>
        </Button>
      </div>
    </div>
  );
}

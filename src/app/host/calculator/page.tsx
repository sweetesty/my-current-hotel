import type { Metadata } from "next";

import { EarningsCalculator } from "@/components/host/earnings-calculator";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { destinations } from "@/lib/data/destinations";
import { getPublishedProperties } from "@/server/queries/properties";

export const metadata: Metadata = {
  title: "What could you earn?",
  description:
    "Estimate what your property could earn, using real nightly rates from listings near you.",
};

/**
 * Earnings calculator.
 *
 * Deliberately OUTSIDE the (dashboard) route group, so it is not behind the
 * host-role guard. It is linked from the homepage and its entire audience is
 * people who are not hosts yet — putting it behind the guard would bounce
 * every one of them into onboarding before they had a reason to start.
 *
 * The market rates it works from are computed from published listings, so the
 * estimate moves with real supply instead of a number someone typed once.
 */
export default async function CalculatorPage() {
  /**
   * Fetched once, before the loop.
   *
   * Previously awaited inside .map for every destination, and again inside
   * the same iteration for the currency — two queries per city, in a callback
   * that cannot await at all.
   */
  const published = await getPublishedProperties();

  // Median nightly rate per city, from live published units.
  const markets = destinations
    .map((d) => {
      const rates = published
        .filter((p) => p.city === d.city)
        .flatMap((p) => p.units.map((u) => u.baseNightlyMinor))
        .sort((a, b) => a - b);

      if (!rates.length) return null;

      return {
        city: d.city,
        countryCode: d.countryCode,
        currency: rates.length ? published.find((p) => p.city === d.city)!.currency : "NGN",
        medianMinor: rates[Math.floor(rates.length / 2)]!,
        sampleSize: rates.length,
      };
    })
    .filter((m): m is NonNullable<typeof m> => m !== null);

  const commissionBps = Number(process.env.PLATFORM_HOST_COMMISSION_BPS ?? 1200);

  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-[900px] px-4 py-10 sm:px-6 sm:py-14">
        <header className="mb-8 max-w-[62ch]">
          <h1 className="text-h1 text-fg">What could you earn?</h1>
          <p className="mt-3 text-body text-fg-muted">
            An estimate from real nightly rates on this platform, not a projection. Move the
            inputs to match your property.
          </p>
        </header>

        <EarningsCalculator markets={markets} commissionBps={commissionBps} />
      </main>
      <SiteFooter />
    </>
  );
}

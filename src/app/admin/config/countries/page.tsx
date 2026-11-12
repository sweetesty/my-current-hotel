import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, Globe, Info } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { destinations } from "@/lib/data/destinations";
import { countryName } from "@/lib/countries";
import { getAllBookings, getAllProperties, getAllUsers } from "@/server/queries/admin";
import { formatMoney } from "@/lib/format";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Markets", robots: { index: false, follow: false } };

/**
 * Markets the platform operates in, derived from live supply rather than a
 * hand-maintained list.
 *
 * A "market" here is a country: it is the level at which currency, tax
 * treatment, payout rails and short-let registration rules actually differ.
 * Cities are shown underneath because that is how guests search.
 */
export default async function AdminCountriesPage() {
  const admin = await requireMyProfile();

  const byCountry = new Map<
    string,
    {
      code: string;
      country: string;
      currency: string;
      listings: number;
      published: number;
      hosts: Set<string>;
      bookings: number;
      grossMinor: number;
      cities: Set<string>;
    }
  >();

  /**
   * Real listings and bookings.
   *
   * Every market figure on this page came from the property, booking and
   * user FIXTURES — so an admin judging where supply is thin was reading
   * about a catalogue that does not exist.
   */
  const [properties, allBookings, users] = await Promise.all([
    getAllProperties(1000),
    getAllBookings(1000),
    getAllUsers(1000),
  ]);

  // Bookings grouped by property, so the loop below is not N queries.
  const bookingsByProperty = new Map<string, typeof allBookings>();
  for (const b of allBookings) {
    const list = bookingsByProperty.get(b.propertyId) ?? [];
    list.push(b);
    bookingsByProperty.set(b.propertyId, list);
  }

  for (const p of properties) {
    const entry = byCountry.get(p.countryCode) ?? {
      code: p.countryCode,
      country: countryName(p.countryCode),
      currency: p.currency,
      listings: 0,
      published: 0,
      hosts: new Set<string>(),
      bookings: 0,
      grossMinor: 0,
      cities: new Set<string>(),
    };

    entry.listings += 1;
    if (p.status === "published") entry.published += 1;
    entry.hosts.add(p.hostId);
    entry.cities.add(p.city);

    for (const b of bookingsByProperty.get(p.id) ?? []) {
      entry.bookings += 1;
      entry.grossMinor += b.totalMinor;
    }

    byCountry.set(p.countryCode, entry);
  }

  const markets = [...byCountry.values()].sort((a, b) => b.grossMinor - a.grossMinor);

  // Destinations we promote but have no supply in — a content/supply mismatch
  // worth surfacing, because an empty search result is worse than no tile.
  const promotedWithoutSupply = destinations.filter(
    (d) => !properties.some((p) => p.city === d.city && p.status === "published"),
  );

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Markets"
      subtitle={`${markets.length} countr${markets.length === 1 ? "y" : "ies"} with live supply`}
    >
      <div className="space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href="/admin/config">Back to configuration</Link>
        </Button>

        <Alert tone="info" icon={Info} title="Derived from supply, not configured">
          A country appears here once a property exists in it. Currency, tax treatment and payout
          rails are per-market settings — changing them affects every listing and every future
          payout in that country, so they are not editable inline.
        </Alert>

        <Card>
          <CardHeader title="Markets" description="Ordered by gross booking value." />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left">
              <caption className="sr-only">Markets by supply and volume</caption>
              <thead className="border-y border-border-subtle bg-bg-subtle">
                <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                  <th scope="col" className="px-5 py-3 font-semibold">Country</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Currency</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">Listings</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">Hosts</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">Bookings</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">Gross value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {markets.map((m) => (
                  <tr key={m.code}>
                    <th scope="row" className="px-5 py-4 font-normal">
                      <span className="flex items-center gap-2 text-body-sm font-semibold text-fg">
                        <Globe className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                        {m.country}
                        <Badge tone="neutral" size="sm">{m.code}</Badge>
                      </span>
                      <span className="mt-1 block max-w-80 text-body-sm text-fg-subtle">
                        {[...m.cities].sort().join(" · ")}
                      </span>
                    </th>
                    <td className="px-5 py-4 text-body-sm text-fg-muted">{m.currency}</td>
                    <td className="px-5 py-4 text-right text-body-sm tnum">
                      <span className="text-fg">{m.listings}</span>
                      <span className="block text-fg-subtle">{m.published} live</span>
                    </td>
                    <td className="px-5 py-4 text-right text-body-sm text-fg-muted tnum">{m.hosts.size}</td>
                    <td className="px-5 py-4 text-right text-body-sm text-fg-muted tnum">{m.bookings}</td>
                    <td className="px-5 py-4 text-right text-body-sm font-medium text-fg tnum">
                      {formatMoney(m.grossMinor, m.currency as "NGN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {promotedWithoutSupply.length > 0 && (
          <Card>
            <CardHeader
              title="Promoted destinations with no live listings"
              description="These tiles appear on the homepage and lead to an empty search. Either acquire supply or stop promoting them."
            />
            <div className="flex flex-wrap gap-1.5 p-5 pt-0">
              {promotedWithoutSupply.map((d) => (
                <Badge key={d.slug} tone="warning" size="sm">
                  {d.city}, {d.countryCode}
                </Badge>
              ))}
            </div>
          </Card>
        )}

        <Card>
          <CardHeader
            title="Coverage"
            description={`${users.filter((u) => u.roles.includes("host")).length} hosts across all markets.`}
          />
          <p className="p-5 pt-0 text-body-sm text-fg-muted">
            Adding a market requires a currency with a published FX source, a payout rail that
            reaches local bank accounts, and a decision on whether short-let registration is
            legally required. None of that is self-service.
          </p>
        </Card>
      </div>
    </DashboardShell>
  );
}

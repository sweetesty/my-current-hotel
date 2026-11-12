import Link from "next/link";
import type { Metadata } from "next";
import { Home, Search, Star } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge, PropertyStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { Input } from "@/components/ui/form";
import { PROPERTY_TYPE_BY_KEY } from "@/lib/data/taxonomy";
import { formatMoney } from "@/lib/format";
import type { PropertyStatus } from "@/lib/data/types";
import { getAllBookings, getAllProperties, getAllUsers } from "@/server/queries/admin";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "All properties",
  robots: { index: false, follow: false },
};

const FILTERS: { key: string; label: string; match?: PropertyStatus }[] = [
  { key: "all", label: "All" },
  { key: "published", label: "Published", match: "published" },
  { key: "pending_review", label: "Pending review", match: "pending_review" },
  { key: "changes_requested", label: "Changes requested", match: "changes_requested" },
  { key: "unpublished", label: "Unpublished", match: "unpublished" },
  { key: "suspended", label: "Suspended", match: "suspended" },
];

type Props = { searchParams: Promise<{ status?: string; q?: string }> };

/**
 * Every listing on the platform, in one table.
 *
 * Distinct from the moderation queue: that one shows what needs a decision,
 * this one answers "where is this property and what state is it in" — the
 * question support asks when a guest calls about a listing that has since been
 * unpublished.
 */
export default async function AdminPropertiesPage({ searchParams }: Props) {
  const { status, q } = await searchParams;
  const admin = await requireMyProfile();

  const [properties, users, allBookings] = await Promise.all([
    getAllProperties(500),
    getAllUsers(500),
    getAllBookings(500),
  ]);

  // Keyed for the lookups inside the table rows, which cannot await.
  const userMap = Object.fromEntries(users.map((u) => [u.id, u]));
  const activeKey = status ?? "all";
  const active = FILTERS.find((f) => f.key === activeKey) ?? FILTERS[0]!;

  let list = properties.filter((p) => !active.match || p.status === active.match);

  if (q) {
    const needle = q.toLowerCase();
    list = list.filter((p) => {
      const host = userMap[p.hostId ?? ""];
      return (
        (p.title ?? "").toLowerCase().includes(needle) ||
        (p.city ?? "").toLowerCase().includes(needle) ||
        (host?.displayName ?? "").toLowerCase().includes(needle)
      );
    });
  }

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="All properties"
      subtitle={`${properties.length} listings · ${properties.filter((p) => p.status === "published").length} published`}
    >
      <div className="space-y-5">
        <Card>
          <div className="flex flex-wrap items-center gap-3 p-4">
            <form className="min-w-56 flex-1" role="search">
              <label htmlFor="q" className="sr-only">Search properties</label>
              <Input
                id="q"
                name="q"
                type="search"
                defaultValue={q}
                placeholder="Search by title, city or host"
                leadingIcon={<Search aria-hidden />}
              />
            </form>
            <nav className="flex flex-wrap gap-1.5" aria-label="Filter properties">
              {FILTERS.map((f) => (
                <Link
                  key={f.key}
                  href={f.key === "all" ? "/admin/properties" : `/admin/properties?status=${f.key}`}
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
            </nav>
          </div>
        </Card>

        {list.length === 0 ? (
          <EmptyState
            icon={Home}
            title="No properties match"
            description={q ? `Nothing found for “${q}”.` : "No listings in this filter."}
            primaryAction={{ label: "Clear filters", href: "/admin/properties" }}
          />
        ) : (
          <Card>
            <CardHeader title={`${list.length} propert${list.length === 1 ? "y" : "ies"}`} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left">
                <caption className="sr-only">All platform listings</caption>
                <thead className="border-y border-border-subtle bg-bg-subtle">
                  <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                    <th scope="col" className="px-5 py-3 font-semibold">Property</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Host</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Type</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">From</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Bookings</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Status</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {list.map((p) => {
                    const host = userMap[p.hostId ?? ""];
                    const type = PROPERTY_TYPE_BY_KEY[p.propertyType];
                    // From the denormalised column rather than a units join — see the
                    // note in queries/admin.ts.
                    const lowest = p.minNightlyMinor ?? 0;
                    const bookingCount = allBookings.filter((b) => b.propertyId === p.id).length;

                    return (
                      <tr key={p.id}>
                        <th scope="row" className="px-5 py-4 font-normal">
                          <Link
                            href={`/admin/moderation/listings/${p.id}`}
                            className="block max-w-72 truncate text-body-sm font-semibold text-fg hover:text-brand"
                          >
                            {(p.title ?? "Untitled")}
                          </Link>
                          <span className="block text-body-sm text-fg-subtle">
                            {p.city}, {p.countryCode}
                            {(p.ratingCount ?? 0) > 0 && (
                              <span className="ml-2 inline-flex items-center gap-1">
                                <Star className="size-3 fill-current" aria-hidden />
                                {(p.ratingAvg ?? 0).toFixed(1)} ({p.ratingCount})
                              </span>
                            )}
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
                          {type?.label ?? p.propertyType}
                          <span className="block text-fg-subtle">
                            {p.instanceCount ?? 0} room{(p.instanceCount ?? 0) === 1 ? "" : "s"}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-right text-body-sm text-fg tnum">
                          {Number.isFinite(lowest) ? formatMoney(lowest, p.currency) : "—"}
                        </td>
                        <td className="px-5 py-4 text-right text-body-sm text-fg-muted tnum">
                          {bookingCount}
                        </td>
                        <td className="px-5 py-4">
                          <PropertyStatusBadge status={p.status} />
                          {p.bookingMode === "instant" && (
                            <Badge tone="brand" size="sm" className="mt-1">Instant</Badge>
                          )}
                        </td>
                        <td className="px-5 py-4 text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="secondary" asChild>
                              <Link href={`/admin/moderation/listings/${p.id}`}>Review</Link>
                            </Button>
                            {p.status === "published" && (
                              <Button size="sm" variant="ghost" asChild>
                                <Link href={`/rooms/${p.slug}`}>View</Link>
                              </Button>
                            )}
                          </div>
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

import Link from "next/link";
import type { Metadata } from "next";
import { CalendarCheck, Search } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { Input } from "@/components/ui/form";
import { formatDate, formatMoney } from "@/lib/format";
import type { BookingStatus } from "@/lib/data/types";
import { getAllBookings, getAllProperties, getAllUsers } from "@/server/queries/admin";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Bookings", robots: { index: false, follow: false } };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "upcoming", label: "Upcoming" },
  { key: "in_stay", label: "In stay" },
  { key: "cancelled", label: "Cancelled" },
  { key: "disputed", label: "Payment issues" },
] as const;

export const STATUS_TONE: Record<BookingStatus, "success" | "danger" | "warning" | "neutral" | "brand"> = {
  hold: "warning",
  pending_host: "warning",
  pending_payment: "warning",
  confirmed: "success",
  in_stay: "brand",
  completed: "neutral",
  cancelled_guest: "danger",
  cancelled_host: "danger",
  cancelled_admin: "danger",
  expired: "neutral",
  declined: "danger",
  no_show: "danger",
};

type Props = { searchParams: Promise<{ filter?: string; q?: string }> };

/**
 * Platform-wide booking oversight.
 *
 * Unlike the host view, this crosses every host and guest — it exists so
 * support can answer "what happened to reference MCH-xxxx" without asking the
 * host. Sorted newest first because support work is almost always about
 * something that just happened.
 */
export default async function AdminBookingsPage({ searchParams }: Props) {
  const { filter, q } = await searchParams;
  const admin = await requireMyProfile();
  const activeKey = filter ?? "all";

  const [bookings, properties, users] = await Promise.all([
    getAllBookings(500),
    getAllProperties(500),
    getAllUsers(500),
  ]);

  // Keyed for the lookups inside the rows, which cannot await.
  const propertyMap = Object.fromEntries(properties.map((x) => [x.id, x]));
  const userMap = Object.fromEntries(users.map((x) => [x.id, x]));

  let list = [...bookings].sort((a, b) =>
    (b.createdAt ?? "").localeCompare(a.createdAt ?? ""),
  );

  list = list.filter((b) => {
    switch (activeKey) {
      case "upcoming":
        return b.status === "confirmed" || b.status === "pending_host" || b.status === "pending_payment";
      case "in_stay":
        return b.status === "in_stay";
      case "cancelled":
        return b.status.startsWith("cancelled") || b.status === "declined" || b.status === "no_show";
      case "disputed":
        return b.paymentStatus === "disputed" || b.paymentStatus === "failed";
      default:
        return true;
    }
  });

  if (q) {
    const needle = q.toLowerCase();
    list = list.filter((b) => {
      const prop = propertyMap[b.propertyId];
      const guest = userMap[b.guestId];
      return (
        b.ref.toLowerCase().includes(needle) ||
        (prop?.title ?? "").toLowerCase().includes(needle) ||
        (guest?.displayName ?? "").toLowerCase().includes(needle) ||
        (guest?.email ?? "").toLowerCase().includes(needle)
      );
    });
  }

  const grossMinor = list.reduce((sum, b) => sum + b.totalMinor, 0);

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Bookings"
      subtitle={`${bookings.length} reservations across the platform`}
    >
      <div className="space-y-5">
        <Card>
          <div className="flex flex-wrap items-center gap-3 p-4">
            <form className="min-w-56 flex-1" role="search">
              <label htmlFor="q" className="sr-only">Search bookings</label>
              <Input
                id="q"
                name="q"
                type="search"
                defaultValue={q}
                placeholder="Search by reference, property or guest"
                leadingIcon={<Search aria-hidden />}
              />
            </form>
            <nav className="flex flex-wrap gap-1.5" aria-label="Filter bookings">
              {FILTERS.map((f) => (
                <Link
                  key={f.key}
                  href={f.key === "all" ? "/admin/bookings" : `/admin/bookings?filter=${f.key}`}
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
            icon={CalendarCheck}
            title="No bookings match"
            description={q ? `Nothing found for “${q}”.` : "No reservations in this filter."}
            primaryAction={{ label: "Clear filters", href: "/admin/bookings" }}
          />
        ) : (
          <Card>
            <CardHeader
              title={`${list.length} booking${list.length === 1 ? "" : "s"}`}
              description={`${formatMoney(grossMinor, "NGN")} gross value in this view`}
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left">
                <caption className="sr-only">Platform bookings</caption>
                <thead className="border-y border-border-subtle bg-bg-subtle">
                  <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                    <th scope="col" className="px-5 py-3 font-semibold">Reference</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Property</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Guest</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Dates</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Value</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Status</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {list.map((b) => {
                    const prop = propertyMap[b.propertyId];
                    const guest = userMap[b.guestId];
                    return (
                      <tr key={b.id}>
                        <th scope="row" className="px-5 py-4 font-normal">
                          <Link
                            href={`/admin/bookings/${b.ref}`}
                            className="font-mono text-body-sm font-semibold text-fg hover:text-brand"
                          >
                            {b.ref}
                          </Link>
                          <span className="block text-body-sm text-fg-subtle">
                            Booked {formatDate(b.createdAt, "en-GB")}
                          </span>
                        </th>
                        <td className="px-5 py-4">
                          <span className="block max-w-64 truncate text-body-sm text-fg">
                            {prop?.title ?? "Unknown"}
                          </span>
                          <span className="block text-body-sm text-fg-subtle">
                            {prop?.city}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          {guest ? (
                            <Link href={`/admin/users/${guest.id}`} className="text-body-sm text-fg hover:text-brand">
                              {guest.displayName}
                            </Link>
                          ) : (
                            <span className="text-body-sm text-fg-subtle">Unknown</span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-body-sm text-fg-muted tnum">
                          {formatDate(b.checkIn, "en-GB")} – {formatDate(b.checkOut, "en-GB")}
                          <span className="block text-fg-subtle">
                            {b.nights}n · {b.adults + b.children} guests
                          </span>
                        </td>
                        <td className="px-5 py-4 text-right text-body-sm font-medium text-fg tnum">
                          {formatMoney(b.totalMinor, b.currency)}
                        </td>
                        <td className="px-5 py-4">
                          <Badge tone={STATUS_TONE[b.status]} size="sm">
                            {b.status.replace(/_/g, " ")}
                          </Badge>
                          {(b.paymentStatus === "disputed" || b.paymentStatus === "failed") && (
                            <Badge tone="danger" size="sm" className="mt-1">
                              payment {b.paymentStatus}
                            </Badge>
                          )}
                        </td>
                        <td className="px-5 py-4 text-right">
                          <Button size="sm" variant="secondary" asChild>
                            <Link href={`/admin/bookings/${b.ref}`}>View</Link>
                          </Button>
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

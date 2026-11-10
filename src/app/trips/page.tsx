import Link from "next/link";
import type { Metadata } from "next";
import { CalendarX2, Compass, History, Plane } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { TripCard } from "@/components/trips/trip-card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { partitionBookings } from "@/lib/data/bookings";
import { getMyTrips } from "@/server/queries/bookings";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Trips", robots: { index: false, follow: false } };

const TABS = [
  { key: "upcoming", label: "Upcoming", icon: Plane },
  { key: "past", label: "Past", icon: History },
  { key: "cancelled", label: "Cancelled", icon: CalendarX2 },
] as const;

type Props = { searchParams: Promise<{ tab?: string }> };

export default async function TripsPage({ searchParams }: Props) {
  const { tab } = await searchParams;
  const active = (TABS.find((t) => t.key === tab)?.key ?? "upcoming") as (typeof TABS)[number]["key"];

  const user = await requireMyProfile();
  const all = await getMyTrips();
  const grouped = partitionBookings(all);
  const list = grouped[active];

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="Your trips"
      subtitle={`${grouped.upcoming.length} upcoming · ${grouped.past.length} completed`}
      actions={
        <Button asChild>
          <Link href="/search">Book another stay</Link>
        </Button>
      }
    >
      {/* ------------------------------------------------------------- tabs */}
      <div className="mb-6 border-b border-border">
        <nav className="-mb-px flex gap-1" aria-label="Trip status">
          {TABS.map((t) => {
            const count = grouped[t.key].length;
            const isActive = t.key === active;
            return (
              <Link
                key={t.key}
                href={`/trips?tab=${t.key}`}
                aria-current={isActive ? "page" : undefined}
                className={
                  isActive
                    ? "flex items-center gap-2 border-b-2 border-brand px-4 py-3 text-body font-semibold text-brand"
                    : "flex items-center gap-2 border-b-2 border-transparent px-4 py-3 text-body text-fg-muted transition-colors hover:border-border-strong hover:text-fg"
                }
              >
                <t.icon className="size-4" aria-hidden />
                {t.label}
                <span className="text-body-sm text-fg-subtle tnum">({count})</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {list.length === 0 ? (
        <EmptyState
          icon={active === "upcoming" ? Compass : active === "past" ? History : CalendarX2}
          title={
            active === "upcoming"
              ? "Nothing booked yet"
              : active === "past"
                ? "No completed stays yet"
                : "No cancelled bookings"
          }
          description={
            active === "upcoming"
              ? "When you book a place, it appears here with directions, check-in instructions and a direct line to your host."
              : active === "past"
                ? "Once you've checked out of a stay, it moves here so you can leave a review or book the same place again."
                : "Good — nothing has fallen through. Anything you cancel will be listed here with its refund status."
          }
          primaryAction={
            active === "cancelled" ? undefined : { label: "Find somewhere to stay", href: "/search" }
          }
        />
      ) : (
        <ul className="space-y-4">
          {list.map((booking) => (
            <li key={booking.id}>
              <TripCard booking={booking} />
            </li>
          ))}
        </ul>
      )}
    </DashboardShell>
  );
}

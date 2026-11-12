import Link from "next/link";
import type { Metadata } from "next";
import { Home } from "lucide-react";

import { AvailabilityCalendar } from "@/components/host/availability-calendar";
import { getHostCalendar } from "@/server/queries/host-calendar";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import { getMyProperties } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Calendar", robots: { index: false, follow: false } };

type Props = { searchParams: Promise<{ property?: string }> };

export default async function HostCalendarPage({ searchParams }: Props) {
  const { property: propertyId } = await searchParams;
  const host = await requireMyProfile();
  const properties = (await getMyProperties()).filter((p) =>
    ["published", "approved", "unpublished"].includes(p.status),
  );

  const selected = properties.find((p) => p.id === propertyId) ?? properties[0];

  /**
   * Real availability for the units on screen.
   *
   * Loaded here rather than in the client component so the grid is correct
   * on first paint — a calendar that shows everything free for a moment and
   * then corrects itself is one a host can act on in that moment.
   */
  const activeUnits = selected?.units.filter((u) => u.isActive) ?? [];
  const nightsByUnit = await getHostCalendar(activeUnits.map((u) => u.id));

  if (!selected) {
    return (
      <DashboardShell
        user={host}
        role="host"
      tabs={hostTabs(host.id)}
        groups={hostNav(host.id)}
        title="Calendar"
        subtitle="Availability and nightly rates"
      >
        <EmptyState
          icon={Home}
          title="No live listings to manage"
          description="Once a listing is approved and published you can set rates, block dates and manage minimum stays here."
          primaryAction={{ label: "Go to listings", href: "/host/listings" }}
        />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell
      user={host}
      role="host"
      groups={hostNav(host.id)}
      title="Calendar"
      subtitle="Drag to select nights, then set rates, minimum stays or block them."
      actions={
        <Button variant="secondary" asChild>
          <Link href={`/host/listings/${selected.id}/channels`}>Calendar sync</Link>
        </Button>
      }
    >
      {/* ------------------------------------------------- property switcher */}
      {properties.length > 1 && (
        <nav className="mb-6 flex flex-wrap gap-2" aria-label="Choose a property">
          {properties.map((p) => (
            <Link
              key={p.id}
              href={`/host/calendar?property=${p.id}`}
              aria-current={p.id === selected.id ? "page" : undefined}
              className={cn(
                "rounded-full border px-4 py-2 text-body-sm font-medium transition-colors",
                p.id === selected.id
                  ? "border-brand bg-brand text-brand-fg"
                  : "border-border bg-surface text-fg hover:border-border-strong hover:bg-bg-subtle",
              )}
            >
              {p.title}
            </Link>
          ))}
        </nav>
      )}

      <AvailabilityCalendar
        property={selected}
        units={activeUnits}
        nightsByUnit={nightsByUnit}
      />
    </DashboardShell>
  );
}

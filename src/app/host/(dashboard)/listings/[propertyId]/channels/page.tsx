import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { AlertTriangle, ArrowLeft, Link2, RefreshCw } from "lucide-react";

import { CalendarSyncForm } from "@/components/host/calendar-sync";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { getPropertyById } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

type Props = { params: Promise<{ propertyId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { propertyId } = await params;
  const property = await getPropertyById(propertyId);
  return {
    title: property ? `Calendar sync · ${property.title}` : "Not found",
    robots: { index: false, follow: false },
  };
}

/**
 * Calendar synchronisation over iCal.
 *
 * The export URL is per-unit, not per-property: another platform syncing a
 * whole-property feed would block every room type when one sells, which is
 * exactly the double-booking this is meant to prevent.
 *
 * iCal is poll-based and nobody polls instantly — an honest page says so
 * rather than implying real-time sync it cannot deliver.
 */
export default async function ListingChannelsPage({ params }: Props) {
  const { propertyId } = await params;
  const property = await getPropertyById(propertyId);
  const host = await requireMyProfile();

  if (!property || property.hostId !== host.id) notFound();

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Calendar sync"
      subtitle={property.title}
    >
      <div className="max-w-3xl space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href={`/host/listings/${property.id}`}>Back to listing</Link>
        </Button>

        <Alert tone="warning" icon={AlertTriangle} title="iCal is not instant">
          Both sides poll — typically every 15 to 60 minutes, and the interval is set by the other
          platform, not by us. A same-day booking elsewhere can still reach you before the sync
          does. If a property is listed in several places, leave a buffer or accept requests
          manually rather than instantly.
        </Alert>

        {/* ---------------------------------------------------------- export */}
        <Card>
          <CardHeader
            title="Export — give this to other platforms"
            description="One read-only feed per room type. Bookings taken here appear as blocked dates there."
          />
          <ul className="divide-y divide-border-subtle">
            {property.units.map((unit) => (
              <li key={unit.id} className="p-5">
                <p className="text-body-sm font-medium text-fg">{unit.name}</p>
                <p className="mb-2 text-body-sm text-fg-subtle">
                  {unit.instanceCount} room{unit.instanceCount === 1 ? "" : "s"} of this type
                </p>
                <code className="block overflow-x-auto rounded-lg bg-bg-muted px-3 py-2 font-mono text-caption text-fg-muted">
                  {siteUrl}/api/ical/{unit.id}.ics
                </code>
              </li>
            ))}
          </ul>
          <p className="border-t border-border-subtle px-5 py-4 text-body-sm text-fg-muted">
            These URLs contain no guest names and no booking references — only busy periods. Anyone
            holding one learns when the property is occupied and nothing else.
          </p>
        </Card>

        {/* ---------------------------------------------------------- import */}
        <Card>
          <CardHeader
            title="Import — pull in calendars from elsewhere"
            description="Dates busy on another platform become unbookable here."
          />
          <div className="p-5 pt-0">
            <CalendarSyncForm units={property.units.map((u) => ({ id: u.id, name: u.name }))} />
          </div>
        </Card>

        <Card>
          <div className="flex items-start gap-3 p-5">
            <RefreshCw className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
            <div className="text-body-sm text-fg-muted">
              <p className="font-medium text-fg">What syncs, and what does not</p>
              <p>Busy and available dates sync both ways.</p>
              <p>
                Rates, minimum stays and guest details do not. iCal carries no price field, so a
                rate change here never reaches another platform — set those separately in each.
              </p>
              <p className="mt-2">
                A two-way rates and availability API is on the roadmap and is not available yet.
                See <Link href="/partners" className="text-brand underline underline-offset-4">partners</Link>.
              </p>
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-start gap-3 p-5">
            <Link2 className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
            <p className="text-body-sm text-fg-muted">
              Blocking dates by hand is always available from the{" "}
              <Link href="/host/calendar" className="text-brand underline underline-offset-4">
                calendar
              </Link>{" "}
              and takes effect immediately.
            </p>
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";

import { UnitForm } from "@/components/host/unit-form";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Button } from "@/components/ui/button";
import { getPropertyById } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

type Props = { params: Promise<{ propertyId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { propertyId } = await params;
  const property = await getPropertyById(propertyId);
  return {
    title: property ? `Add a room type · ${property.title}` : "Not found",
    robots: { index: false, follow: false },
  };
}

/**
 * Add a room type.
 *
 * "Room type", not "room". The supply model is property → unit → instance: a
 * unit is a KIND of room and instanceCount is how many identical ones exist.
 * A 24-room hotel with three layouts is three units, not twenty-four — and
 * getting that wrong is the difference between the booking engine allocating
 * correctly and a host maintaining two dozen near-duplicate listings.
 */
export default async function NewUnitPage({ params }: Props) {
  const { propertyId } = await params;
  const property = await getPropertyById(propertyId);
  const host = await requireMyProfile();

  if (!property || property.hostId !== host.id) notFound();

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Add a room type"
      subtitle={property.title}
    >
      <div className="max-w-2xl space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href={`/host/listings/${property.id}`}>Back to listing</Link>
        </Button>

        <UnitForm propertyId={property.id} currency={property.currency} />
      </div>
    </DashboardShell>
  );
}

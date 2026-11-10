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
import { unitRoomUsageAction } from "@/server/actions/unit";

type Props = { params: Promise<{ propertyId: string; unitId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { propertyId } = await params;
  const property = await getPropertyById(propertyId);
  return {
    title: property ? `Edit room type · ${property.title}` : "Not found",
    robots: { index: false, follow: false },
  };
}

/**
 * Edit a room type.
 *
 * "Edit this room type" in the listing editor linked here and the route did
 * not exist — only units/new did. So a wrong bed count or a wrong nightly
 * rate was permanent once a unit had been added, and the only way out was to
 * create a second room type and leave the first one wrong.
 *
 * The room COUNT is the field that needs care: reducing it deletes
 * unit_instances, and an instance with a confirmed booking cannot go. The
 * database enforces that; this page shows how many are booked so the host
 * knows before they try rather than after a number quietly refuses to move.
 */
export default async function EditUnitPage({ params }: Props) {
  const { propertyId, unitId } = await params;
  const property = await getPropertyById(propertyId);
  const host = await requireMyProfile();

  if (!property || property.hostId !== host.id) notFound();

  const unit = property.units.find((u) => u.id === unitId);
  if (!unit) notFound();

  const roomUsage = await unitRoomUsageAction(unitId);

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title={`Edit ${unit.name}`}
      subtitle={property.title}
    >
      <div className="mb-5">
        <Button variant="ghost" size="sm" asChild leadingIcon={<ArrowLeft aria-hidden />}>
          <Link href={`/host/listings/${propertyId}`}>Back to the listing</Link>
        </Button>
      </div>

      <UnitForm
        propertyId={propertyId}
        currency={property.currency}
        unit={{
          id: unit.id,
          name: unit.name,
          unitType: unit.unitType,
          maxAdults: unit.maxAdults,
          maxChildren: unit.maxChildren,
          bedrooms: unit.bedrooms,
          beds: unit.beds,
          bathrooms: unit.bathrooms,
          instanceCount: roomUsage?.total ?? unit.instanceCount,
          baseNightlyMinor: unit.baseNightlyMinor,
          cleaningFeeMinor: unit.cleaningFeeMinor ?? 0,
          sizeSqm: unit.sizeSqm,
        }}
        roomUsage={roomUsage}
      />
    </DashboardShell>
  );
}

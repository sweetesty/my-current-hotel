import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { ListingEditor } from "@/components/host/listing-editor";
import { getPropertyById } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

type Props = { params: Promise<{ propertyId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { propertyId } = await params;
  const property = await getPropertyById(propertyId);
  return {
    title: property ? `Edit — ${property.title}` : "Edit listing",
    robots: { index: false, follow: false },
  };
}

export default async function EditListingPage({ params }: Props) {
  const { propertyId } = await params;
  const host = await requireMyProfile();
  const property = await getPropertyById(propertyId);

  // A host may only edit their own listing. 404 rather than 403 so the page
  // never confirms that somebody else's property id exists.
  if (!property || property.hostId !== host.id) notFound();

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title={property.title}
      subtitle="Changes to a live listing publish immediately. Photos and pricing are reviewed."
      backHref="/host/listings"
    >
      <ListingEditor property={property} />
    </DashboardShell>
  );
}

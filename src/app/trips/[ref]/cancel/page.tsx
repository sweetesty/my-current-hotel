import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { CancelBooking } from "@/components/trips/cancel-booking";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { getBookingByRef } from "@/server/queries/bookings";
import { getPropertyById } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";
import { refundPreview } from "@/lib/pricing";

type Props = { params: Promise<{ ref: string }> };

export const metadata: Metadata = {
  title: "Cancel booking",
  robots: { index: false, follow: false },
};

export default async function CancelTripPage({ params }: Props) {
  const { ref } = await params;
  /**
   * Read through RLS, not the fixture map.
   *
   * The fixture lookup returned nothing for a real booking reference, so this
   * route 404'd on bookings that plainly exist.
   */
  const [booking, user] = await Promise.all([getBookingByRef(ref), requireMyProfile()]);

  if (!booking || booking.guestId !== user.id) notFound();

  const property = await getPropertyById(booking.propertyId);
  if (!property) notFound();

  /**
   * The refund is computed on the server from the policy snapshot stored on the
   * booking — not from the property's current policy, which the host may have
   * changed since. The guest is always held to the terms they agreed to.
   */
  const preview = refundPreview(
    booking.breakdown,
    booking.cancellationTier,
    booking.checkIn,
    new Date(2026, 10, 2),
  );

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="Cancel this booking"
      subtitle={`${property.title} · ${booking.ref}`}
      backHref={`/trips/${booking.ref}`}
    >
      <CancelBooking booking={booking} property={property} preview={preview} />
    </DashboardShell>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft, Info } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { ChangeRequestForm } from "@/components/trips/change-request";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { getBookingByRef } from "@/server/queries/bookings";
import { getPropertyById } from "@/server/queries/properties";
import { getPublicProfile, requireMyProfile } from "@/server/queries/profiles";
import { formatDate, formatMoney } from "@/lib/format";

type Props = { params: Promise<{ ref: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { ref } = await params;
  return { title: `Change ${ref}`, robots: { index: false, follow: false } };
}

/**
 * Request a change to a booking.
 *
 * A REQUEST, not an edit. Dates and guest counts are inventory — changing them
 * unilaterally could double-book the host or exceed the unit's occupancy. The
 * host accepts or declines, and until they do nothing about the reservation
 * moves.
 *
 * Any price difference is settled when the change is accepted, never now: a
 * quote generated here and charged later is the same forgery hole that
 * migration 0009 closed on the booking path.
 */
export default async function TripChangePage({ params }: Props) {
  const { ref } = await params;
  /**
   * Read through RLS, not the fixture map.
   *
   * The fixture lookup returned nothing for a real booking reference, so this
   * route 404'd on bookings that plainly exist.
   */
  const [booking, user] = await Promise.all([getBookingByRef(ref), requireMyProfile()]);

  if (!booking || booking.guestId !== user.id) notFound();

  const [property, host] = await Promise.all([
    getPropertyById(booking.propertyId),
    getPublicProfile(booking.hostId),
  ]);
  if (!property) notFound();
  const unit = property?.units.find((u) => u.id === booking.unitId);

  const changeable = booking.status === "confirmed" || booking.status === "pending_host";

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="Request a change"
      subtitle={`${booking.ref} · ${property?.title ?? "Unknown property"}`}
    >
      <div className="max-w-2xl space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href={`/trips/${booking.ref}`}>Back to trip</Link>
        </Button>

        {!changeable ? (
          <Alert tone="info" title="This booking cannot be changed">
            It is {booking.status.replace(/_/g, " ")}. If you need help,{" "}
            <Link href="/help/contact" className="underline underline-offset-4">
              contact support
            </Link>{" "}
            quoting {booking.ref}.
          </Alert>
        ) : (
          <>
            <Card>
              <CardHeader title="Your booking now" />
              <dl className="divide-y divide-border-subtle">
                <Row label="Dates" value={`${formatDate(booking.checkIn, "en-GB")} – ${formatDate(booking.checkOut, "en-GB")}`} />
                <Row label="Nights" value={String(booking.nights)} />
                <Row
                  label="Guests"
                  value={`${booking.adults} adult${booking.adults === 1 ? "" : "s"}${booking.children ? `, ${booking.children} children` : ""}`}
                />
                <Row label="Unit" value={unit?.name ?? "—"} />
                <Row label="Paid" value={formatMoney(booking.totalMinor, booking.currency)} />
              </dl>
            </Card>

            <Alert tone="info" icon={Info} title="How this works">
              <ul className="ml-5 list-disc space-y-1">
                <li>
                  {host?.displayName ?? "The host"} has to accept. Nothing changes until they do,
                  and your current dates stay held in the meantime.
                </li>
                <li>
                  If the new dates cost more, you pay the difference when it is accepted. If they
                  cost less, the difference is refunded.
                </li>
                <li>
                  New dates must be available. A request for dates somebody else has booked will be
                  declined.
                </li>
                <li>
                  Cancelling and rebooking is sometimes cheaper, sometimes not — check your{" "}
                  <Link href={`/trips/${booking.ref}/cancel`} className="underline underline-offset-4">
                    cancellation terms
                  </Link>{" "}
                  before deciding.
                </li>
              </ul>
            </Alert>

            <ChangeRequestForm
              bookingRef={booking.ref}
              checkIn={booking.checkIn}
              checkOut={booking.checkOut}
              adults={booking.adults}
              children={booking.children}
              maxOccupancy={unit?.maxOccupancy ?? 2}
              currency={booking.currency}
            />
          </>
        )}
      </div>
    </DashboardShell>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
      <dt className="text-body-sm text-fg-muted">{label}</dt>
      <dd className="text-body-sm text-fg tnum">{value}</dd>
    </div>
  );
}

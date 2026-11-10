import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { AlertTriangle, ArrowLeft } from "lucide-react";

import { HostCancelForm } from "@/components/host/cancel-reservation";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { formatDate, formatMoney } from "@/lib/format";
import { getBookingByRef } from "@/server/queries/bookings";
import { getPropertyById } from "@/server/queries/properties";
import { getPublicProfiles, requireMyProfile } from "@/server/queries/profiles";

type Props = { params: Promise<{ ref: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { ref } = await params;
  return { title: `Cancel ${ref}`, robots: { index: false, follow: false } };
}

/**
 * Host-initiated cancellation.
 *
 * Leads with the consequences rather than the form, because this is the single
 * most damaging thing a host can do to a guest and the penalties are real:
 * a fee, the dates blocked, and an automatic note published on the listing.
 */
export default async function HostCancelPage({ params }: Props) {
  const { ref } = await params;
  const booking = await getBookingByRef(ref);
  const host = await requireMyProfile();

  if (!booking || booking.hostId !== host.id) notFound();

  /**
   * After the guard, deliberately.
   *
   * `booking` is non-null only from here, and resolving a guest's profile for
   * a booking that is not ours would be a disclosure in itself — the lookup
   * must not happen before we know the caller is entitled to the booking.
   */
  const userMap = await getPublicProfiles([booking.guestId]);

  const property = await getPropertyById(booking.propertyId);
  const guest = userMap[booking.guestId];

  // Already over or already cancelled — nothing to do, and offering the form
  // would imply otherwise.
  const terminal =
    booking.status.startsWith("cancelled") ||
    booking.status === "completed" ||
    booking.status === "declined" ||
    booking.status === "expired";

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Cancel reservation"
      subtitle={`${booking.ref} · ${property?.title ?? "Unknown property"}`}
    >
      <div className="max-w-2xl space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href={`/host/reservations/${booking.ref}`}>Back to reservation</Link>
        </Button>

        {terminal ? (
          <Alert tone="info" title="Nothing to cancel">
            This reservation is already {booking.status.replace(/_/g, " ")}.
          </Alert>
        ) : (
          <>
            <Alert tone="danger" icon={AlertTriangle} title="What cancelling does">
              <ul className="ml-5 list-disc space-y-1">
                <li>
                  {guest?.displayName ?? "The guest"} is refunded in full —{" "}
                  {formatMoney(booking.totalMinor, booking.currency)}, including every fee,
                  regardless of your cancellation policy.
                </li>
                <li>A host cancellation fee is deducted from your next payout.</li>
                <li>
                  The dates {formatDate(booking.checkIn, "en-GB")} –{" "}
                  {formatDate(booking.checkOut, "en-GB")} are blocked on your calendar and cannot be
                  rebooked.
                </li>
                <li>An automatic note is published on your listing. It cannot be removed.</li>
                <li>Repeated cancellations lead to removal from the platform.</li>
              </ul>
            </Alert>

            <Card>
              <CardHeader
                title="Before you cancel"
                description="Most of these are faster than cancelling, and none of them carry a penalty."
              />
              <ul className="space-y-2 p-5 pt-0 text-body-sm text-fg-muted">
                <li>
                  <Link href={`/host/inbox?booking=${booking.id}`} className="text-brand underline underline-offset-4">
                    Message the guest
                  </Link>{" "}
                  — a date change they agree to is not a cancellation.
                </li>
                <li>
                  If the property is genuinely unavailable, say so. Guests are far more
                  understanding before they travel than on arrival.
                </li>
                <li>
                  Serious illness, property damage or a government restriction waives the fee.
                  Choose that reason below and we will ask for evidence.
                </li>
              </ul>
            </Card>

            <HostCancelForm bookingRef={booking.ref} />
          </>
        )}
      </div>
    </DashboardShell>
  );
}

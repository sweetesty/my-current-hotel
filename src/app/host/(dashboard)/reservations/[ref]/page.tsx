import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  ArrowLeft, CalendarDays, MessageSquare, Phone, Users, Wallet,
} from "lucide-react";

import { RequestDecision } from "@/components/host/request-decision";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { formatDate, formatMoney } from "@/lib/format";
import { getBookingByRef } from "@/server/queries/bookings";
import { getPropertyById } from "@/server/queries/properties";
import { getPublicProfiles, requireMyProfile } from "@/server/queries/profiles";

type Props = { params: Promise<{ ref: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { ref } = await params;
  return { title: `${ref} · Reservations`, robots: { index: false, follow: false } };
}

/**
 * One reservation, from the host's side.
 *
 * Deliberately NOT the admin view of the same booking. A host sees their own
 * payout and the guest's contact details; they do not see the platform's
 * commission breakdown, the guest's other trips, or anything about the
 * payment instrument.
 */
export default async function HostReservationPage({ params }: Props) {
  const { ref } = await params;
  const booking = await getBookingByRef(ref);
  const host = await requireMyProfile();

  // Not found AND not yours both render 404. A host probing references must
  // not be able to tell the difference — "that booking exists but is not
  // yours" is a disclosure.
  if (!booking || booking.hostId !== host.id) notFound();

  /**
   * After the guard, deliberately.
   *
   * `booking` is non-null only from here, and resolving a guest's profile for
   * a booking that is not ours would itself be a disclosure — the lookup must
   * not happen before the caller is known to be entitled to the booking.
   */
  const userMap = await getPublicProfiles([booking.guestId]);

  const property = await getPropertyById(booking.propertyId);
  const guest = userMap[booking.guestId];
  const unit = property?.units.find((u) => u.id === booking.unitId);

  const cancelled = booking.status.startsWith("cancelled") || booking.status === "declined";
  const upcoming = booking.status === "confirmed" || booking.status === "pending_host";

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title={booking.ref}
      subtitle={property?.title ?? "Unknown property"}
    >
      <div className="space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href="/host/reservations">Back to reservations</Link>
        </Button>

        {booking.status === "pending_host" && (
          <Alert tone="warning" title="Awaiting your decision">
            This guest is waiting. The request expires automatically if you do not respond, and a
            declined or expired request counts against your response rate.
          </Alert>
        )}

        {cancelled && (
          <Alert tone="danger" title={`Cancelled by the ${booking.cancelledBy ?? "platform"}`}>
            {booking.cancellationReason ?? "No reason was recorded."} The dates are back on your
            calendar.
          </Alert>
        )}

        {/* --------------------------------------------------------- guest */}
        <Card>
          <CardHeader title="Guest" />
          <div className="flex flex-wrap items-start gap-4 p-5 pt-0">
            {guest && (
              <span className="relative size-12 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
                <SafeImage src={guest.avatarUrl} alt="" fill sizes="48px" className="object-cover" wrapperClassName="absolute inset-0" />
              </span>
            )}
            <div className="min-w-48 flex-1">
              <p className="text-body font-semibold text-fg">{guest?.displayName ?? "Unknown guest"}</p>
              <p className="text-body-sm text-fg-muted">
                {guest?.city ? `${guest.city}, ` : ""}
                {guest?.countryCode} · member since {formatDate(guest?.memberSince, "en-GB")}
              </p>
              {/*
                Contact details appear only once the booking is confirmed.
                Before that there is no reason for a host to hold a stranger's
                phone number, and plenty of reason not to.
              */}
              {booking.status === "confirmed" || booking.status === "in_stay" || booking.status === "completed" ? (
                <p className="mt-1 flex items-center gap-2 text-body-sm text-fg">
                  <Phone className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
                  {guest?.phone ?? "No phone on file"}
                </p>
              ) : (
                <p className="mt-1 text-body-sm text-fg-subtle">
                  Contact details are shared once the booking is confirmed.
                </p>
              )}
            </div>
            <Button variant="secondary" size="sm" leadingIcon={<MessageSquare aria-hidden />} asChild>
              <Link href={`/host/inbox?booking=${booking.id}`}>Message</Link>
            </Button>
          </div>
        </Card>

        {/* ---------------------------------------------------------- stay */}
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader title="Stay" />
            <dl className="divide-y divide-border-subtle">
              <Row icon={CalendarDays} label="Check in" value={formatDate(booking.checkIn, "en-GB", "long")} />
              <Row icon={CalendarDays} label="Check out" value={formatDate(booking.checkOut, "en-GB", "long")} />
              <Row icon={CalendarDays} label="Nights" value={String(booking.nights)} />
              <Row
                icon={Users}
                label="Guests"
                value={[
                  `${booking.adults} adult${booking.adults === 1 ? "" : "s"}`,
                  booking.children ? `${booking.children} children` : null,
                  booking.infants ? `${booking.infants} infants` : null,
                ].filter(Boolean).join(", ")}
              />
              <Row icon={Users} label="Unit" value={unit?.name ?? "—"} />
            </dl>
          </Card>

          {/* -------------------------------------------------------- money */}
          <Card>
            <CardHeader
              title="Your earnings"
              description="What reaches your account, after commission."
            />
            <dl className="divide-y divide-border-subtle">
              <Row icon={Wallet} label="Guest paid" value={formatMoney(booking.totalMinor, booking.currency)} />
              <Row icon={Wallet} label="Your payout" value={formatMoney(booking.hostPayoutMinor, booking.currency)} strong />
            </dl>
            <p className="px-5 py-4 text-body-sm text-fg-muted">
              {cancelled
                ? "No payout is due on a cancelled reservation."
                : "Released 24 hours after check-in. An open dispute holds it until resolved."}
            </p>
            <div className="border-t border-border-subtle p-5">
              <Button variant="secondary" size="sm" asChild>
                <Link href="/host/earnings">Earnings</Link>
              </Button>
            </div>
          </Card>
        </div>

        {(booking.guestMessage || booking.specialRequests) && (
          <Card>
            <CardHeader title="From the guest" />
            <div className="space-y-3 p-5 pt-0 text-body-sm text-fg-muted">
              {booking.guestMessage && <p>{booking.guestMessage}</p>}
              {booking.specialRequests && (
                <p>
                  <span className="font-medium text-fg">Special requests: </span>
                  {booking.specialRequests}
                </p>
              )}
            </div>
          </Card>
        )}

        {upcoming && (
          <Card>
            <CardHeader title="Actions" />
            <div className="flex flex-wrap gap-2 p-5 pt-0">
              {booking.status === "pending_host" && (
                /*
                 * The third copy of this decision, and the third dead one.
                 * Same component as the list and the queue.
                 */
                <RequestDecision
                  bookingRef={booking.ref}
                  bookingId={booking.id}
                  respondBy={booking.hostRespondBy ?? null}
                />
              )}
              <Button size="sm" variant="secondary" className="text-danger-fg" asChild>
                <Link href={`/host/reservations/${booking.ref}/cancel`}>Cancel reservation</Link>
              </Button>
            </div>
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}

function Row({
  icon: Icon,
  label,
  value,
  strong,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 px-5 py-3">
      <Icon className="size-4 shrink-0 text-fg-subtle" aria-hidden />
      <dt className="min-w-24 flex-1 text-body-sm text-fg-muted">{label}</dt>
      <dd className={strong ? "text-body font-semibold text-fg tnum" : "text-body-sm text-fg tnum"}>
        {value}
      </dd>
    </div>
  );
}

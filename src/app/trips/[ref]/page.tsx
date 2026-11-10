import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import {
  CalendarX2, Car, Clock, Download, KeyRound, Lock, MapPin, MessageSquare,
  Phone, Receipt, ShieldCheck, Star, Users, Wifi,
} from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { PriceBreakdown } from "@/components/property/price-breakdown";
import { BookingStatusBadge, PaymentStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { getBookingByRef } from "@/lib/data/bookings";
import { propertiesById } from "@/lib/data/properties";
import { CANCELLATION_POLICIES } from "@/lib/data/taxonomy";
import { currentGuest, usersById } from "@/lib/data/users";
import { formatDate, formatDateRange, formatMoney, parseDate } from "@/lib/format";
import { freeCancellationUntil } from "@/lib/pricing";

type Props = { params: Promise<{ ref: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { ref } = await params;
  const booking = getBookingByRef(ref);
  return {
    title: booking ? `Trip ${booking.ref}` : "Trip",
    robots: { index: false, follow: false },
  };
}

const TODAY = new Date(2026, 10, 2);

export default async function TripDetailPage({ params }: Props) {
  const { ref } = await params;
  const booking = getBookingByRef(ref);
  const user = currentGuest;

  // A guest may only open their own booking. In production this is RLS; the
  // 404 (rather than 403) is deliberate — it doesn't confirm the ref exists.
  if (!booking || booking.guestId !== user.id) notFound();

  const property = propertiesById[booking.propertyId]!;
  const unit = property.units.find((u) => u.id === booking.unitId)!;
  const host = usersById[booking.hostId]!;
  const policy = CANCELLATION_POLICIES[booking.cancellationTier];
  const freeCancel = freeCancellationUntil(booking.cancellationTier, booking.checkIn);

  const daysToArrival = Math.ceil(
    (parseDate(booking.checkIn).getTime() - TODAY.getTime()) / 86_400_000,
  );

  /** Exact address and access codes unlock 48 hours before check-in. */
  const accessUnlocked =
    ["in_stay", "completed"].includes(booking.status) ||
    (booking.status === "confirmed" && daysToArrival <= 2);

  const isUpcoming = ["confirmed", "pending_host"].includes(booking.status);
  const isPast = ["completed", "no_show"].includes(booking.status);
  const isCancelled = booking.status.startsWith("cancelled");

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title={property.title}
      subtitle={`${booking.ref} · ${formatDateRange(booking.checkIn, booking.checkOut, "en-GB")}`}
      backHref="/trips"
      actions={
        <>
          <Button variant="secondary" asChild leadingIcon={<MessageSquare aria-hidden />}>
            <Link href={`/messages?booking=${booking.id}`}>Message {host.givenName}</Link>
          </Button>
          <Button variant="secondary" asChild leadingIcon={<Receipt aria-hidden />}>
            <Link href={`/bookings/${booking.ref}/receipt`}>Receipt</Link>
          </Button>
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          {/* ------------------------------------------------------- status */}
          <div className="flex flex-wrap items-center gap-2">
            <BookingStatusBadge status={booking.status} />
            <PaymentStatusBadge status={booking.paymentStatus} />
            {booking.instanceLabel && (
              <span className="text-body-sm text-fg-muted">{booking.instanceLabel}</span>
            )}
          </div>

          {isUpcoming && daysToArrival > 0 && (
            <Alert
              tone={accessUnlocked ? "success" : "info"}
              icon={accessUnlocked ? KeyRound : Clock}
              title={
                daysToArrival === 1
                  ? "You arrive tomorrow"
                  : `You arrive in ${daysToArrival} days`
              }
            >
              {accessUnlocked
                ? "Your exact address and access instructions are unlocked below."
                : `Access details and the exact address unlock 48 hours before check-in — that's ${formatDate(booking.checkIn, "en-GB", "long")} minus two days.`}
            </Alert>
          )}

          {isCancelled && (
            <Alert tone="danger" icon={CalendarX2} title="This booking was cancelled">
              {booking.cancellationReason}
              {booking.refundMinor != null && (
                <>
                  {" "}
                  <strong>{formatMoney(booking.refundMinor, booking.currency)}</strong> was refunded
                  to your original payment method.
                </>
              )}
            </Alert>
          )}

          {/* ------------------------------------------------------ property */}
          <Card>
            <div className="flex flex-col gap-4 p-5 sm:flex-row">
              <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-lg bg-bg-muted sm:aspect-auto sm:h-32 sm:w-44">
                {property.photos[0] && (
                  <SafeImage
                    src={property.photos[0].url}
                    alt={property.photos[0].alt}
                    fill
                    sizes="(max-width: 640px) 100vw, 176px"
                    className="object-cover"
                    wrapperClassName="absolute inset-0"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-h3">
                  <Link href={`/rooms/${property.slug}`} className="hover:text-brand">
                    {property.title}
                  </Link>
                </h2>
                <p className="mt-1 flex items-center gap-1.5 text-body-sm text-fg-muted">
                  <MapPin className="size-3.5" aria-hidden />
                  {accessUnlocked
                    ? `${property.addressLine1}, ${property.city}, ${property.country}`
                    : `${property.neighbourhood ?? property.city}, ${property.country}`}
                </p>
                <p className="mt-2 text-body-sm text-fg-muted">{unit.name}</p>
                {!accessUnlocked && (
                  <p className="mt-2 flex items-center gap-1.5 text-body-sm text-fg-subtle">
                    <Lock className="size-3.5" aria-hidden />
                    Exact address hidden until 48 hours before check-in
                  </p>
                )}
              </div>
            </div>

            <dl className="grid gap-px border-t border-border-subtle bg-border-subtle sm:grid-cols-3">
              <div className="bg-surface p-4">
                <dt className="text-overline text-fg-subtle">Check-in</dt>
                <dd className="mt-1 text-body font-semibold text-fg">
                  {formatDate(booking.checkIn, "en-GB", "long")}
                </dd>
                <dd className="text-body-sm text-fg-muted">From {property.checkInFrom}</dd>
              </div>
              <div className="bg-surface p-4">
                <dt className="text-overline text-fg-subtle">Check-out</dt>
                <dd className="mt-1 text-body font-semibold text-fg">
                  {formatDate(booking.checkOut, "en-GB", "long")}
                </dd>
                <dd className="text-body-sm text-fg-muted">By {property.checkOutBy}</dd>
              </div>
              <div className="bg-surface p-4">
                <dt className="text-overline text-fg-subtle">Guests</dt>
                <dd className="mt-1 flex items-center gap-1.5 text-body font-semibold text-fg tnum">
                  <Users className="size-4 text-fg-muted" aria-hidden />
                  {booking.adults + booking.children}
                </dd>
                <dd className="text-body-sm text-fg-muted tnum">
                  {booking.nights} night{booking.nights === 1 ? "" : "s"}
                </dd>
              </div>
            </dl>
          </Card>

          {/* ------------------------------------------------ access details */}
          <Card>
            <CardHeader
              title="Getting in"
              description={
                accessUnlocked
                  ? "Everything you need on arrival."
                  : "Unlocks 48 hours before check-in."
              }
            />
            <div className="px-5 pb-5">
              {accessUnlocked ? (
                <ul className="space-y-4">
                  <li className="flex gap-3">
                    <MapPin className="mt-0.5 size-4.5 shrink-0 text-fg-muted" aria-hidden />
                    <div>
                      <p className="text-body font-medium text-fg">Address</p>
                      <p className="text-body-sm text-fg-muted">
                        {property.addressLine1}, {property.neighbourhood}, {property.city}
                        {property.postalCode && `, ${property.postalCode}`}, {property.country}
                      </p>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <KeyRound className="mt-0.5 size-4.5 shrink-0 text-fg-muted" aria-hidden />
                    <div>
                      <p className="text-body font-medium text-fg">Check-in method</p>
                      <p className="text-body-sm text-fg-muted">
                        {property.amenityKeys.includes("self_checkin")
                          ? "Self check-in with a keypad. Your code is 4471# — it activates at your check-in time and expires at check-out."
                          : property.amenityKeys.includes("24h_reception")
                            ? "Reception is staffed around the clock. Bring photo ID matching the booking name."
                            : `${host.givenName} will meet you. Message them when you're close.`}
                      </p>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <Phone className="mt-0.5 size-4.5 shrink-0 text-fg-muted" aria-hidden />
                    <div>
                      <p className="text-body font-medium text-fg">Host contact</p>
                      <p className="text-body-sm text-fg-muted">
                        {host.displayName} · {host.phone ?? "message through the app"}
                      </p>
                    </div>
                  </li>
                  {property.amenityKeys.includes("wifi") && (
                    <li className="flex gap-3">
                      <Wifi className="mt-0.5 size-4.5 shrink-0 text-fg-muted" aria-hidden />
                      <div>
                        <p className="text-body font-medium text-fg">Wi-Fi</p>
                        <p className="text-body-sm text-fg-muted">
                          Network and password are posted inside the property.
                        </p>
                      </div>
                    </li>
                  )}
                  {property.gettingAround && (
                    <li className="flex gap-3">
                      <Car className="mt-0.5 size-4.5 shrink-0 text-fg-muted" aria-hidden />
                      <div>
                        <p className="text-body font-medium text-fg">Getting there</p>
                        <p className="text-body-sm text-fg-muted">{property.gettingAround}</p>
                      </div>
                    </li>
                  )}
                </ul>
              ) : (
                <div className="rounded-lg border border-dashed border-border bg-bg-subtle p-6 text-center">
                  <Lock className="mx-auto mb-3 size-6 text-fg-subtle" aria-hidden />
                  <p className="text-body text-fg">
                    Access details unlock {daysToArrival - 2} day
                    {daysToArrival - 2 === 1 ? "" : "s"} from now
                  </p>
                  <p className="mt-1 text-body-sm text-fg-muted">
                    This protects hosts from having their exact address circulated. Message{" "}
                    {host.givenName} any time before then.
                  </p>
                </div>
              )}
            </div>
          </Card>

          {/* ---------------------------------------------------- what to do */}
          {booking.specialRequests && (
            <Card>
              <CardHeader title="Your requests" />
              <div className="px-5 pb-5">
                <p className="text-body text-fg">{booking.specialRequests}</p>
                <p className="mt-2 text-body-sm text-fg-muted">
                  Requests aren&apos;t guaranteed. {host.givenName} will confirm what they can do.
                </p>
              </div>
            </Card>
          )}

          {/* --------------------------------------------------- house rules */}
          <Card>
            <CardHeader title="House rules" />
            <ul className="space-y-2.5 px-5 pb-5 text-body text-fg">
              <li>
                Check-in from {property.checkInFrom}, check-out by {property.checkOutBy}
              </li>
              <li>Maximum {property.maxOccupancy} guests</li>
              <li>{property.houseRules.pets ? "Pets allowed" : "No pets"}</li>
              <li>{property.houseRules.smoking ? "Smoking allowed" : "No smoking"}</li>
              <li>{property.houseRules.parties ? "Events allowed" : "No parties or events"}</li>
              {property.houseRules.quietHoursFrom && (
                <li>
                  Quiet hours {property.houseRules.quietHoursFrom}–{property.houseRules.quietHoursTo}
                </li>
              )}
            </ul>
          </Card>
        </div>

        {/* ---------------------------------------------------------- aside */}
        <aside className="space-y-5">
          <Card>
            <CardHeader title="What you paid" />
            <div className="px-5 pb-5">
              <PriceBreakdown breakdown={booking.breakdown} />
            </div>
          </Card>

          {isUpcoming && (
            <Card>
              <CardHeader title="Change or cancel" />
              <div className="space-y-3 px-5 pb-5">
                <p className="text-body-sm text-fg-muted">
                  <strong className="text-fg">{policy.label}</strong> — {policy.summary}
                </p>
                {freeCancel && (
                  <p className="rounded-lg bg-success-bg px-3 py-2 text-body-sm text-success-fg">
                    Free cancellation until {formatDate(freeCancel, "en-GB", "long")}.
                  </p>
                )}
                <div className="flex flex-col gap-2">
                  <Button variant="secondary" block asChild>
                    <Link href={`/trips/${booking.ref}/change`}>Change dates or guests</Link>
                  </Button>
                  <Button variant="ghost" block asChild>
                    <Link href={`/trips/${booking.ref}/cancel`} className="text-danger-fg">
                      Cancel booking
                    </Link>
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {isPast && (
            <Card>
              <CardHeader title="How was it?" />
              <div className="space-y-3 px-5 pb-5">
                <p className="text-body-sm text-fg-muted">
                  You have 14 days after check-out to review. Your review and {host.givenName}
                  &apos;s publish together.
                </p>
                <Button block asChild leadingIcon={<Star aria-hidden />}>
                  <Link href={`/trips/${booking.ref}/review`}>Write a review</Link>
                </Button>
              </div>
            </Card>
          )}

          <Card>
            <CardHeader title="Your host" />
            <div className="px-5 pb-5">
              <div className="flex items-center gap-3">
                <span className="relative size-12 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
                  <SafeImage
                    src={host.avatarUrl}
                    alt=""
                    fill
                    sizes="48px"
                    className="object-cover"
                    wrapperClassName="absolute inset-0"
                  />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-body font-semibold text-fg">{host.displayName}</p>
                  <p className="text-body-sm text-fg-muted">
                    {host.responseTimeMins
                      ? `Replies in about ${host.responseTimeMins < 60 ? `${host.responseTimeMins} min` : `${Math.round(host.responseTimeMins / 60)}h`}`
                      : "Host"}
                  </p>
                </div>
              </div>
              <Button variant="secondary" block className="mt-4" asChild>
                <Link href={`/messages?booking=${booking.id}`}>Send a message</Link>
              </Button>
            </div>
          </Card>

          <Alert tone="info" icon={ShieldCheck} title="If something's wrong">
            Tell us within 24 hours of check-in and we&apos;ll rehouse you or refund you. Your
            payment is held by us until then.
            <div className="mt-3">
              <Button size="sm" variant="secondary" asChild>
                <Link href={`/help/contact?booking=${booking.ref}`}>Contact support</Link>
              </Button>
            </div>
          </Alert>

          <Button variant="ghost" block asChild leadingIcon={<Download aria-hidden />}>
            <Link href={`/bookings/${booking.ref}/receipt`}>Download receipt</Link>
          </Button>
        </aside>
      </div>
    </DashboardShell>
  );
}

import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import {
  CalendarX2, Car, Clock, KeyRound, Lock, MapPin, MessageSquare,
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
import { CompletePayment } from "@/components/trips/complete-payment";
import { bankTransferConfigured, getBankDetails } from "@/lib/bank-details";
import { getPendingClaimForBooking } from "@/server/queries/transfers";
import { AddressActions } from "@/components/trips/address-actions";
import { ChangeStatus } from "@/components/trips/change-status";
import { getChangeRequests } from "@/server/queries/change-requests";
import { getBalanceDue } from "@/server/queries/balance";
import { getBookingByRef } from "@/server/queries/bookings";
import { exactLocation, getPropertyById } from "@/server/queries/properties";
import { CANCELLATION_POLICIES } from "@/lib/data/taxonomy";
import { getPublicProfile, requireMyProfile } from "@/server/queries/profiles";
import { formatDate, formatDateRange, formatMoney, formatTimeOfDay, parseDate } from "@/lib/format";
import { freeCancellationUntil } from "@/lib/pricing";

type Props = { params: Promise<{ ref: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { ref } = await params;
  const booking = await getBookingByRef(ref);
  return {
    title: booking ? `Trip ${booking.ref}` : "Trip",
    robots: { index: false, follow: false },
  };
}

/**
 * Today, read when the page renders.
 *
 * This was a module-level `new Date(2026, 10, 2)`, so every "days until
 * check-in" on the page counted from a fixed date and drifted further out of
 * true with each passing day.
 */
function today() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export default async function TripDetailPage({ params }: Props) {
  const { ref } = await params;

  /**
   * Both of these read through RLS now.
   *
   * The page previously called the FIXTURE getBookingByRef, so a real booking
   * reference found nothing and the route 404'd — which is what
   * /trips/MCH-VLY-XJ3S was, on a booking that genuinely exists.
   *
   * The ownership check below is kept even though RLS already enforces it.
   * The policy is what makes it safe; this line is what makes it OBVIOUS, and
   * it still matters for a host or admin who CAN read the row but should not
   * see it on the guest's trip page.
   */
  const [booking, user] = await Promise.all([getBookingByRef(ref), requireMyProfile()]);

  // 404 rather than 403, deliberately — it doesn't confirm the ref exists.
  if (!booking || booking.guestId !== user.id) notFound();

  const [property, hostProfile] = await Promise.all([
    getPropertyById(booking.propertyId),
    getPublicProfile(booking.hostId),
  ]);
  if (!property) notFound();

  /**
   * A missing host profile must not cost the guest their trip page.
   *
   * It should not happen — bookings.host_id is NOT NULL — but a closed
   * account or a mid-deletion row would otherwise 404 somebody out of the
   * record of a stay they have paid for and are about to travel to. The
   * fallback degrades the page to "your host"; everything that actually
   * matters here (dates, address, reference, cancellation terms) is on the
   * booking, not the profile.
   */
  const host = hostProfile ?? {
    id: booking.hostId,
    displayName: booking.hostGivenName ?? "Your host",
    givenName: booking.hostGivenName ?? "your host",
    avatarUrl: booking.hostAvatarUrl ?? "",
    phone: undefined,
    responseTimeMins: undefined,
  };

  const unit = property.units.find((u) => u.id === booking.unitId);
  const policy = CANCELLATION_POLICIES[booking.cancellationTier];
  const freeCancel = freeCancellationUntil(booking.cancellationTier, booking.checkIn);

  const daysToArrival = Math.ceil(
    (parseDate(booking.checkIn).getTime() - today().getTime()) / 86_400_000,
  );

  /** Exact address and access codes unlock 48 hours before check-in. */
  const accessUnlocked =
    ["in_stay", "completed"].includes(booking.status) ||
    (booking.status === "confirmed" && daysToArrival <= 2);

  const isUpcoming = ["confirmed", "pending_host"].includes(booking.status);
  const isPast = ["completed", "no_show"].includes(booking.status);
  const isCancelled = booking.status.startsWith("cancelled");

  /**
   * Expired and declined had no branch at all.
   *
   * The page showed two bare badges — "Expired" and "Unpaid" — and then said
   * nothing. A guest looking at that cannot tell whether they owe money,
   * whether they were charged, whether the room is gone, or what to do next,
   * and there was no route back to booking it.
   *
   * `expired` means the hold lapsed before payment. `declined` means the host
   * said no. Neither involves a charge, which is exactly the thing somebody
   * staring at an unpaid booking most wants confirmed.
   */
  const isExpired = booking.status === "expired";
  const isDeclined = booking.status === "declined";

  /**
   * Did any money actually move?
   *
   * The totals card was headed "What you paid" unconditionally, so an expired
   * booking that was never charged announced a ₦465,450 payment that does not
   * exist. On a screen about somebody's money, that is the worst kind of
   * wrong — confidently stated and completely false.
   */
  const wasCharged = ["succeeded", "partially_refunded", "refunded", "disputed"].includes(
    booking.paymentStatus,
  );

  /**
   * Still payable — the booking is alive and nothing has been taken.
   *
   * Without this the only route forward from an unpaid booking was to start a
   * new one, which is worse than it sounds: the original hold still has the
   * dates, so the guest would be competing with themselves for the same room,
   * and could lose it entirely if the hold lapsed mid-rebooking.
   *
   * Everything except the payment already exists, so that is all this asks
   * for.
   */
  const awaitingPayment =
    // pending_host is deliberately absent: nothing is payable until the host
    // accepts. See the note in /api/payments/initialize.
    ["hold", "pending_payment", "confirmed"].includes(booking.status) &&
    ["requires_payment", "processing", "failed"].includes(booking.paymentStatus);

  /**
   * What is still owed, which is NOT the total on a changed booking.
   *
   * A confirmed booking reaches this branch when a host accepted a costlier
   * date change: the stay is confirmed and part-paid, and only the difference
   * is outstanding. Showing the total here would quote the guest the whole
   * stay a second time.
   */
  const balanceDueMinor = awaitingPayment
    ? await getBalanceDue(booking.ref)
    : 0;

  const pendingTransferClaim = awaitingPayment
    ? await getPendingClaimForBooking(booking.ref)
    : false;

  /**
   * The most recent date-change request on this booking.
   *
   * The trip page said nothing about these at all — a guest asked, saw a
   * toast, and then had no way to discover what happened. Shown whatever the
   * outcome, because "declined" is just as much an answer somebody is waiting
   * for as "accepted".
   */
  /**
   * The host's actual pin, which a property read never carries.
   *
   * Returns null unless this caller has a confirmed booking — the database
   * decides that, not this page.
   */
  const pin = accessUnlocked ? await exactLocation(property.id) : null;

  /** The address as one string, for display, copying and navigation alike. */
  const fullAddress = [
    property.addressLine1,
    property.neighbourhood,
    property.city,
    property.postalCode,
    property.country,
  ]
    .filter(Boolean)
    .join(", ");

  const changeRequests = await getChangeRequests();
  const latestChange =
    changeRequests.find((r) => r.bookingRef === booking.ref) ?? null;

  /** Re-running the same search is the only useful action on a dead booking. */
  const rebookHref = booking.propertySlug
    ? `/rooms/${booking.propertySlug}?from=${booking.checkIn}&to=${booking.checkOut}&adults=${booking.adults}&children=${booking.children}&rooms=${booking.rooms}`
    : "/search";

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
            <Link href={`/messages?booking=${booking.id}`}>{`Message ${host?.givenName ?? "your host"}`}</Link>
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

          {latestChange && (
            <ChangeStatus
              request={latestChange}
              currency={booking.currency}
              balanceDueMinor={balanceDueMinor}
            />
          )}

          {awaitingPayment && (
            <div id="pay" className="scroll-mt-24">
            <CompletePayment
              bookingRef={booking.ref}
              amountMinor={balanceDueMinor}
              currency={booking.currency}
              bankDetails={getBankDetails()}
              transferAvailable={bankTransferConfigured()}
              pendingClaim={pendingTransferClaim}
            />
            </div>
          )}

          {(isExpired || isDeclined) && (
            <Alert
              tone="warning"
              icon={CalendarX2}
              title={
                isExpired
                  ? "This booking expired before it was paid"
                  : "The host could not take this booking"
              }
            >
              <p>
                {isExpired ? (
                  <>
                    Dates are held for a short time while payment is completed. This one
                    wasn&apos;t paid before the hold ran out, so the room went back on sale.{" "}
                    <strong>You were not charged</strong> — there is nothing to pay and nothing
                    to refund.
                  </>
                ) : (
                  <>
                    {booking.hostGivenName ?? "The host"} declined this request.{" "}
                    <strong>You were not charged.</strong>
                    {booking.cancellationReason ? ` Reason given: ${booking.cancellationReason}` : ""}
                  </>
                )}
              </p>
              {/*
                * An expired booking cannot be revived — the hold is gone and
                * the dates may well have been taken since. The honest action
                * is a fresh booking at the same listing with the same dates
                * carried over, not a "Pay now" button that would fail.
                */}
              <div className="mt-3">
                <Button size="sm" asChild>
                  <Link href={rebookHref}>Check these dates again</Link>
                </Button>
              </div>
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
                <p className="mt-2 text-body-sm text-fg-muted">{unit?.name ?? booking.unitName ?? "Room"}</p>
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
                <dd className="text-body-sm text-fg-muted">From {formatTimeOfDay(property.checkInFrom)}</dd>
              </div>
              <div className="bg-surface p-4">
                <dt className="text-overline text-fg-subtle">Check-out</dt>
                <dd className="mt-1 text-body font-semibold text-fg">
                  {formatDate(booking.checkOut, "en-GB", "long")}
                </dd>
                <dd className="text-body-sm text-fg-muted">By {formatTimeOfDay(property.checkOutBy)}</dd>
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

          {/* ------------------------------------------------ access details
            *
            * Only for a booking that is actually going to happen.
            *
            * This card rendered whatever the status, so an EXPIRED booking —
            * never paid, room already resold — told the guest "Access details
            * unlock 19 days from now", as though they had a stay to turn up
            * to. The countdown was computed correctly; it just had no
            * business being shown.
            */}
          {!isExpired && !isDeclined && !isCancelled && (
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
                      <p className="text-body-sm text-fg-muted">{fullAddress}</p>
                      {/* Plain text until now: a guest outside an airport had
                          to retype it into another app by hand. */}
                      <AddressActions
                        address={fullAddress}
                        lat={pin?.lat}
                        lng={pin?.lng}
                      />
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
          )}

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
                Check-in from {formatTimeOfDay(property.checkInFrom)}, check-out by {formatTimeOfDay(property.checkOutBy)}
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
            {/*
              * The heading follows the PAYMENT status, not the existence of a
              * total. "What you paid" over an expired, never-charged booking
              * announced a payment that never happened.
              */}
            <CardHeader
              title={
                wasCharged
                  ? "What you paid"
                  : isExpired || isDeclined || isCancelled
                    ? "What this would have cost"
                    : "What you will pay"
              }
            />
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

          {/* Labelled for what it does. It said "Download receipt" and only
              navigated — the receipt page now carries a real print/save
              button. */}
          <Button variant="ghost" block asChild leadingIcon={<Receipt aria-hidden />}>
            <Link href={`/bookings/${booking.ref}/receipt`}>View receipt</Link>
          </Button>
        </aside>
      </div>
    </DashboardShell>
  );
}

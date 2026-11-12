import Link from "next/link";
import {
  CalendarX2, Clock, KeyRound, MapPin, MessageSquare, Receipt, Star, Users,
} from "lucide-react";

import { BookingStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SafeImage } from "@/components/ui/safe-image";
import { cancellationReasonLabel } from "@/lib/cancellation-reasons";
import { CANCELLATION_POLICIES } from "@/lib/data/taxonomy";
import type { Booking } from "@/lib/data/types";
import { formatDate, formatDateRange, formatMoney, parseDate } from "@/lib/format";
import { freeCancellationUntil } from "@/lib/pricing";
import { cn } from "@/lib/utils";

/**
 * Nights until check-in.
 *
 * Measured from TODAY. It was pinned to a literal `new Date(2026, 10, 2)`,
 * so every "in N days" on the card counted from a fixed date in the past and
 * drifted further out of true with each day that passed.
 */
function daysUntil(iso: string) {
  const today = new Date();
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.ceil((parseDate(iso).getTime() - midnight.getTime()) / 86_400_000);
}

export function TripCard({ booking }: { booking: Booking }) {
  /**
   * The listing details come WITH the booking now.
   *
   * This read `propertiesById[booking.propertyId]` — the fixture map — which
   * returns undefined for a real booking, so the page crashed on
   * `property.units` before rendering anything. The bookings query embeds
   * what the card prints; see the note on SELECT in server/queries/bookings.
   *
   * Each value falls back rather than asserting with `!`. A booking whose
   * listing has since been archived should still show the trip the guest paid
   * for, not take the page down.
   */
  const policy = CANCELLATION_POLICIES[booking.cancellationTier];
  const freeCancel = freeCancellationUntil(booking.cancellationTier, booking.checkIn);

  const until = daysUntil(booking.checkIn);
  const isUpcoming = ["confirmed", "pending_host", "pending_payment", "hold"].includes(booking.status);
  const isStaying = booking.status === "in_stay";
  const isPast = ["completed", "no_show"].includes(booking.status);
  const isCancelled = booking.status.startsWith("cancelled") || booking.status === "expired" || booking.status === "declined";

  /**
   * Did money actually move?
   *
   * A booking cancelled from a hold was never charged, so calling its total
   * "paid" is a statement about somebody's money that is simply untrue.
   */
  const wasCharged = ["succeeded", "partially_refunded", "refunded", "disputed"].includes(
    booking.paymentStatus,
  );

  /** Access details unlock 48 hours out — mirrors the server-side gate on exact location. */
  const accessUnlocked = isStaying || (isUpcoming && until <= 2);

  return (
    <Card className={cn("overflow-hidden", isCancelled && "opacity-80")}>
      <div className="flex flex-col sm:flex-row">
        <div className="relative aspect-[4/3] w-full shrink-0 bg-bg-muted sm:aspect-auto sm:h-auto sm:w-56">
          {booking.propertyPhotoUrl && (
            <SafeImage
              src={booking.propertyPhotoUrl}
              alt={booking.propertyPhotoAlt ?? ""}
              fill
              sizes="(max-width: 640px) 100vw, 224px"
              className={cn("object-cover", isCancelled && "grayscale")}
              wrapperClassName="absolute inset-0"
            />
          )}
          {isStaying && (
            <span className="absolute left-3 top-3 rounded-full bg-brand px-2.5 py-1 text-caption font-semibold text-brand-fg">
              You&apos;re here now
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <BookingStatusBadge status={booking.status} size="sm" />
                <span className="text-body-sm text-fg-subtle tnum">{booking.ref}</span>
              </div>
              <h3 className="text-h3">
                <Link href={`/trips/${booking.ref}`} className="hover:text-brand">
                  {booking.propertyTitle ?? "Your stay"}
                </Link>
              </h3>
              <p className="mt-1 flex items-center gap-1.5 text-body-sm text-fg-muted">
                <MapPin className="size-3.5" aria-hidden />
                {booking.propertyNeighbourhood ? `${booking.propertyNeighbourhood}, ` : ""}
                {[booking.propertyCity, booking.propertyCountry].filter(Boolean).join(", ")}
              </p>
            </div>

            <p className="shrink-0 text-right">
              <span className="block text-body font-semibold text-fg tnum">
                {formatMoney(booking.totalMinor, booking.currency)}
              </span>
              {/*
                * What the money actually did.
                *
                * This said "total paid" for anything not refunded — including
                * bookings that were never paid for at all. A cancelled trip
                * that had only ever been a hold announced "GH₵77,544 total
                * paid", which is the worst kind of wrong on somebody's own
                * money: confidently stated and completely false.
                *
                * The trip DETAIL page already made this distinction; the card
                * never did, and the card is what people look at.
                */}
              <span className="block text-body-sm text-fg-muted">
                {booking.refundMinor
                  ? `${formatMoney(booking.refundMinor, booking.currency)} refunded`
                  : wasCharged
                    ? "total paid"
                    : isCancelled
                      ? "never charged"
                      : "total"}
              </span>
            </p>
          </div>

          <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-body-sm">
            <div>
              <dt className="text-fg-muted">Dates</dt>
              <dd className="font-medium text-fg tnum">
                {formatDateRange(booking.checkIn, booking.checkOut, "en-GB")}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Nights</dt>
              <dd className="font-medium text-fg tnum">{booking.nights}</dd>
            </div>
            <div>
              <dt className="inline-flex items-center gap-1 text-fg-muted">
                <Users className="size-3.5" aria-hidden /> Guests
              </dt>
              <dd className="font-medium text-fg tnum">{booking.adults + booking.children}</dd>
            </div>
            <div>
              <dt className="text-fg-muted">Room</dt>
              <dd className="font-medium text-fg">{booking.unitName ?? "Room"}</dd>
            </div>
          </dl>

          {/* ------------------------------------------------- status line */}
          {isUpcoming && until > 0 && (
            <p className="mt-4 flex items-center gap-2 rounded-lg bg-brand-subtle px-3 py-2 text-body-sm font-medium text-brand-subtle-fg">
              <Clock className="size-3.5 shrink-0" aria-hidden />
              {until === 1 ? "Check-in is tomorrow" : `Check-in in ${until} days`}
              {accessUnlocked && " · access details are ready"}
            </p>
          )}

          {isStaying && (
            <p className="mt-4 flex items-center gap-2 rounded-lg bg-success-bg px-3 py-2 text-body-sm font-medium text-success-fg">
              <KeyRound className="size-3.5 shrink-0" aria-hidden />
              Checking out {formatDate(booking.checkOut, "en-GB")} by {booking.propertyCheckOutBy ?? "11:00"}
            </p>
          )}

          {isCancelled && booking.cancellationReason && (
            <p className="mt-4 flex items-start gap-2 rounded-lg bg-bg-muted px-3 py-2 text-body-sm text-fg-muted">
              <CalendarX2 className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {cancellationReasonLabel(booking.cancellationReason)}
            </p>
          )}

          {/* ----------------------------------------------------- actions */}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" asChild>
              <Link href={`/trips/${booking.ref}`}>Trip details</Link>
            </Button>

            <Button size="sm" variant="ghost" asChild leadingIcon={<MessageSquare aria-hidden />}>
              <Link href={`/messages?booking=${booking.id}`}>Message {booking.hostGivenName ?? "your host"}</Link>
            </Button>

            {isPast && (
              <Button size="sm" variant="ghost" asChild leadingIcon={<Star aria-hidden />}>
                <Link href={`/trips/${booking.ref}/review`}>Write a review</Link>
              </Button>
            )}

            {isUpcoming && (
              <Button size="sm" variant="ghost" asChild leadingIcon={<CalendarX2 aria-hidden />}>
                <Link href={`/trips/${booking.ref}/cancel`}>Cancel</Link>
              </Button>
            )}

            <Button size="sm" variant="ghost" asChild leadingIcon={<Receipt aria-hidden />}>
              <Link href={`/bookings/${booking.ref}/receipt`}>Receipt</Link>
            </Button>
          </div>

          {isUpcoming && freeCancel && (
            <p className="mt-3 text-body-sm text-fg-subtle">
              {policy.label} policy — free cancellation until {formatDate(freeCancel, "en-GB")}.
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}

import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import {
  CalendarPlus, CheckCircle2, Clock, Download, Mail, MapPin, MessageSquare,
  Printer, Receipt, ShieldCheck, Users,
} from "lucide-react";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { CarRentalCta } from "@/components/layout/car-rental-cta";
import { PriceBreakdown } from "@/components/property/price-breakdown";
import { BookingStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { getBookingByRef } from "@/server/queries/bookings";
import { getPropertyById } from "@/server/queries/properties";
import { CANCELLATION_POLICIES } from "@/lib/data/taxonomy";
import { getPublicProfile } from "@/server/queries/profiles";
import { formatDate, formatMoney } from "@/lib/format";
import { freeCancellationUntil } from "@/lib/pricing";

type Props = {
  params: Promise<{ ref: string }>;
  searchParams: Promise<{ new?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { ref } = await params;

  /**
   * The existence check has to happen HERE, not only in the page body.
   *
   * generateMetadata resolves first and flushes the response head — status
   * 200 — before the body renders. A notFound() after that point streams the
   * not-found UI into an already-committed 200 response: a soft 404. It looks
   * right to a reader and lies to every crawler, monitor and uptime check.
   *
   * Calling it from here fails before anything is written, so the status is
   * a real 404. getBookingByRef is cache()d, so this costs no extra query.
   */
  const booking = await getBookingByRef(ref);
  if (!booking) notFound();

  return { title: `Booking ${ref}`, robots: { index: false, follow: false } };
}

export default async function ConfirmationPage({ params, searchParams }: Props) {
  const { ref } = await params;
  const { new: isNew } = await searchParams;

  /**
   * The REAL booking, scoped by RLS to this guest.
   *
   * This page used to be reached with a hardcoded reference — checkout pushed
   * every guest to the same fabricated confirmation. Now a reference that does
   * not exist, or belongs to somebody else, is a 404: RLS filters the row out
   * before this code runs, so the two cases are indistinguishable from outside
   * and a reference cannot be probed.
   */
  const booking = await getBookingByRef(ref);
  if (!booking) notFound();

  const property = await getPropertyById(booking.propertyId);
  if (!property) notFound();

  const unit = property.units.find((u) => u.id === booking.unitId);

  const [host, guest] = await Promise.all([
    getPublicProfile(booking.hostId),
    getPublicProfile(booking.guestId),
  ]);
  const policy = CANCELLATION_POLICIES[booking.cancellationTier];
  const freeCancel = freeCancellationUntil(booking.cancellationTier, booking.checkIn);

  return (
    <>
      <SiteHeader />

      <main id="main" className="mx-auto max-w-[920px] px-4 py-8 sm:px-6">
        {/* -------------------------------------------------------- success */}
        <div className="mb-8 text-center">
          <span className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-success-bg text-success">
            <CheckCircle2 className="size-7" aria-hidden />
          </span>
          <h1 className="text-h1">
            {isNew ? "You're booked" : `Booking ${booking.ref}`}
          </h1>
          <p className="mt-2 text-body-lg text-fg-muted">
            {isNew
              ? `${host?.givenName ?? "The host"} has been notified. A confirmation email is on its way to you.`
              : `${property.title}, ${property.city}`}
          </p>
          <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2">
            <span className="text-body-sm text-fg-muted">Booking reference</span>
            <span className="text-body font-semibold text-fg tnum">{booking.ref}</span>
          </p>
        </div>

        {/* -------------------------------------------------------- actions */}
        <div className="mb-8 flex flex-wrap justify-center gap-2">
          <Button variant="secondary" size="sm" leadingIcon={<CalendarPlus aria-hidden />} asChild>
            <a
              href={`data:text/calendar;charset=utf8,${encodeURIComponent(
                [
                  "BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT",
                  `SUMMARY:Stay at ${property.title}`,
                  `DTSTART;VALUE=DATE:${booking.checkIn.replace(/-/g, "")}`,
                  `DTEND;VALUE=DATE:${booking.checkOut.replace(/-/g, "")}`,
                  `LOCATION:${property.city}\\, ${property.country}`,
                  `DESCRIPTION:Booking reference ${booking.ref}`,
                  "END:VEVENT", "END:VCALENDAR",
                ].join("\n"),
              )}`}
              download={`${booking.ref}.ics`}
            >
              Add to calendar
            </a>
          </Button>
          <Button variant="secondary" size="sm" leadingIcon={<MessageSquare aria-hidden />} asChild>
            <Link href={`/messages?booking=${booking.id}`}>Message {host?.givenName ?? "the host"}</Link>
          </Button>
          <Button variant="secondary" size="sm" leadingIcon={<Receipt aria-hidden />} asChild>
            <Link href={`/bookings/${booking.ref}/receipt`}>View receipt</Link>
          </Button>
          <Button variant="secondary" size="sm" leadingIcon={<Printer aria-hidden />} asChild>
            <Link href={`/trips/${booking.ref}`}>Trip details</Link>
          </Button>
        </div>

        <div className="space-y-5">
          {/* ------------------------------------------------------ summary */}
          <Card>
            <div className="flex flex-col gap-4 p-5 sm:flex-row">
              <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-lg bg-bg-muted sm:aspect-auto sm:h-36 sm:w-48">
                {property.photos[0] && (
                  <SafeImage
                    src={property.photos[0].url}
                    alt={property.photos[0].alt}
                    fill
                    sizes="(max-width: 640px) 100vw, 192px"
                    priority
                    className="object-cover"
                    wrapperClassName="absolute inset-0"
                  />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <BookingStatusBadge status={booking.status} />
                  {booking.instanceLabel && (
                    <span className="text-body-sm text-fg-muted">{booking.instanceLabel}</span>
                  )}
                </div>
                <h2 className="text-h3">
                  <Link href={`/rooms/${property.slug}`} className="hover:text-brand">
                    {property.title}
                  </Link>
                </h2>
                <p className="flex items-center gap-1.5 text-body-sm text-fg-muted">
                  <MapPin className="size-3.5" aria-hidden />
                  {property.neighbourhood ? `${property.neighbourhood}, ` : ""}
                  {property.city}, {property.country}
                </p>
                {unit && <p className="text-body-sm text-fg-muted">{unit.name}</p>}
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
                <dd className="mt-1 flex items-center gap-1.5 text-body font-semibold text-fg">
                  <Users className="size-4 text-fg-muted" aria-hidden />
                  {booking.adults + booking.children}
                </dd>
                <dd className="text-body-sm text-fg-muted tnum">
                  {booking.nights} night{booking.nights === 1 ? "" : "s"}
                  {booking.rooms > 1 && ` · ${booking.rooms} rooms`}
                </dd>
              </div>
            </dl>
          </Card>

          {/* ---------------------------------------------------- what next */}
          <Card>
            <div className="p-5">
              <h2 className="mb-4 text-h2">What happens next</h2>
              <ol className="space-y-4">
                {[
                  {
                    Icon: Mail,
                    title: "Confirmation email",
                    body: "On its way to you now, with your reference and the host's details.",
                    done: true,
                  },
                  {
                    Icon: MapPin,
                    title: "Exact address, 48 hours before",
                    body: "The precise address, door code and arrival instructions unlock two days before check-in — and appear in your trip details.",
                    done: false,
                  },
                  {
                    Icon: ShieldCheck,
                    title: "Payment released after you arrive",
                    body: `We hold ${formatMoney(booking.totalMinor, booking.currency)} and release the host's share 24 hours after check-in. If the place isn't as described, tell us within that window.`,
                    done: false,
                  },
                  {
                    Icon: MessageSquare,
                    title: "Review, after you leave",
                    body: "You and the host each have 14 days to review. Neither review is published until both are in, or the window closes.",
                    done: false,
                  },
                ].map(({ Icon, title, body, done }) => (
                  <li key={title} className="flex gap-3.5">
                    <span
                      className={
                        done
                          ? "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-success-bg text-success"
                          : "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-bg-muted text-fg-muted"
                      }
                    >
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="text-body font-semibold text-fg">{title}</p>
                      <p className="text-body-sm text-fg-muted">{body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </Card>

          {/* ----------------------------------------------------- payment */}
          <Card>
            <div className="p-5">
              <h2 className="mb-4 text-h2">What you paid</h2>
              <PriceBreakdown breakdown={booking.breakdown} />
              <p className="mt-4 flex items-center gap-2 text-body-sm text-fg-muted">
                <Download className="size-3.5" aria-hidden />
                <Link href={`/bookings/${booking.ref}/receipt`} className="font-medium text-brand underline underline-offset-4">
                  Download a full receipt
                </Link>{" "}
                for expenses or reimbursement.
              </p>
            </div>
          </Card>

          {/* ------------------------------------------------ cancellation */}
          <Alert tone={freeCancel ? "success" : "info"} title={`${policy.label} cancellation`} icon={Clock}>
            {policy.summary}
            {freeCancel && (
              <>
                {" "}
                You can cancel free of charge until{" "}
                <strong>{formatDate(freeCancel, "en-GB", "long")}</strong>.
              </>
            )}
            <div className="mt-3">
              <Button size="sm" variant="secondary" asChild>
                <Link href={`/trips/${booking.ref}/cancel`}>See cancellation options</Link>
              </Button>
            </div>
          </Alert>
        </div>

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild><Link href="/trips">View all my trips</Link></Button>
          <Button variant="secondary" asChild><Link href="/search">Book another stay</Link></Button>
        </div>
        <div className="mt-6">
          <CarRentalCta
            variant="inline"
            city={property?.city}
            pickUp={booking.checkIn}
            dropOff={booking.checkOut}
          />
        </div>

      </main>

      <SiteFooter />
    </>
  );
}

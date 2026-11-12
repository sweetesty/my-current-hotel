import Link from "next/link";
import type { Metadata } from "next";
import { CalendarCheck, Clock, Download, Mail, MapPin, Phone, Users } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { BookingStatusBadge, PaymentStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { formatDate, formatDateRange, formatMoney, parseDate } from "@/lib/format";
import type { BookingStatus } from "@/lib/data/types";
import { RequestDecision } from "@/components/host/request-decision";
import { getMyReservations } from "@/server/queries/bookings";
import { getMyPropertyMap, getPropertyById } from "@/server/queries/properties";
import { getPublicProfiles, requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Reservations", robots: { index: false, follow: false } };

/**
 * Today, read when the page renders.
 *
 * This was the string "2026-11-02", so the "Upcoming" filter was measured
 * against a date in the past and drifted further out of true every day — a
 * stay that had already started still counted as upcoming.
 */
const TODAY = new Date().toISOString().slice(0, 10);

const FILTERS: { key: string; label: string; match: (s: BookingStatus, checkIn: string, checkOut: string) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "pending_host", label: "Requests", match: (s) => s === "pending_host" },
  { key: "upcoming", label: "Upcoming", match: (s, ci) => s === "confirmed" && ci > TODAY },
  { key: "current", label: "Current stays", match: (s) => s === "in_stay" },
  { key: "completed", label: "Completed", match: (s) => s === "completed" || s === "no_show" },
  { key: "cancelled", label: "Cancelled", match: (s) => s.startsWith("cancelled") || s === "expired" || s === "declined" },
];

type Props = { searchParams: Promise<{ status?: string }> };

export default async function HostReservationsPage({ searchParams }: Props) {
  const { status } = await searchParams;
  const host = await requireMyProfile();

  const [propertyMap, all] = await Promise.all([getMyPropertyMap(), getMyReservations()]);

  /**
   * Everyone named on this page, resolved once.
   *
   * usersById was a synchronous fixture map read inside JSX callbacks; the
   * query is async and cannot go there — and it has to come after the
   * bookings it takes its ids from.
   */
  const userMap = await getPublicProfiles(all.map((booking) => booking.guestId));

  const active = FILTERS.find((f) => f.key === status) ?? FILTERS[0]!;
  const list = all.filter((b) => active.match(b.status, b.checkIn, b.checkOut));

  const pending = all.filter((b) => b.status === "pending_host");

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Reservations"
      subtitle={`${all.length} total · ${pending.length} awaiting your response`}
      actions={
        <Button variant="secondary" leadingIcon={<Download aria-hidden />} asChild>
          <Link href="/host/reservations/export">Export CSV</Link>
        </Button>
      }
    >
      {pending.length > 0 && active.key !== "pending_host" && (
        <Alert
          tone="warning"
          title={`${pending.length} request${pending.length === 1 ? "" : "s"} need a decision`}
          icon={Clock}
          className="mb-6"
          action={
            <Button size="sm" asChild>
              <Link href="/host/reservations?status=pending_host">Review now</Link>
            </Button>
          }
        >
          Requests expire after 24 hours and count against your acceptance rate.
        </Alert>
      )}

      {/* ----------------------------------------------------------- filters */}
      <div className="mb-6 border-b border-border">
        <nav className="scrollbar-none -mb-px flex gap-1 overflow-x-auto" aria-label="Filter reservations">
          {FILTERS.map((f) => {
            const count = all.filter((b) => f.match(b.status, b.checkIn, b.checkOut)).length;
            const isActive = f.key === active.key;
            return (
              <Link
                key={f.key}
                href={f.key === "all" ? "/host/reservations" : `/host/reservations?status=${f.key}`}
                aria-current={isActive ? "page" : undefined}
                className={
                  isActive
                    ? "shrink-0 border-b-2 border-brand px-4 py-3 text-body font-semibold text-brand"
                    : "shrink-0 border-b-2 border-transparent px-4 py-3 text-body text-fg-muted transition-colors hover:border-border-strong hover:text-fg"
                }
              >
                {f.label} <span className="text-body-sm text-fg-subtle tnum">({count})</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {list.length === 0 ? (
        <EmptyState
          icon={CalendarCheck}
          title="Nothing in this view"
          description="When a guest books or requests one of your properties, it appears here with their details and the actions you can take."
          primaryAction={{ label: "See all reservations", href: "/host/reservations" }}
        />
      ) : (
        <ul className="space-y-4">
          {list.map((booking) => {
            const property = propertyMap[booking.propertyId]!;
            const unit = property.units.find((u) => u.id === booking.unitId)!;
            const guest = userMap[booking.guestId]!;
            const isPending = booking.status === "pending_host";
            const checkedIn = booking.status === "in_stay" || booking.status === "completed";

            /**
             * Privacy gate: a guest's email and phone are only exposed to the host
             * once the booking is confirmed and within 48 hours of arrival. Before
             * that the host sees a display name and nothing more.
             */
            const daysToArrival = Math.ceil(
              (parseDate(booking.checkIn).getTime() - parseDate(TODAY).getTime()) / 86_400_000,
            );
            const contactVisible =
              ["confirmed", "in_stay", "completed"].includes(booking.status) && daysToArrival <= 2;

            return (
              <li key={booking.id}>
                <Card>
                  <div className="p-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex min-w-0 gap-3">
                        <span className="relative size-12 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
                          <SafeImage
                            src={guest.avatarUrl}
                            alt=""
                            fill
                            sizes="48px"
                            className="object-cover"
                            wrapperClassName="absolute inset-0"
                          />
                        </span>
                        <div className="min-w-0">
                          <div className="mb-1 flex flex-wrap items-center gap-2">
                            <BookingStatusBadge status={booking.status} size="sm" />
                            <PaymentStatusBadge status={booking.paymentStatus} size="sm" />
                            <span className="text-body-sm text-fg-subtle tnum">{booking.ref}</span>
                          </div>
                          <h2 className="text-h3">
                            <Link href={`/host/reservations/${booking.ref}`} className="hover:text-brand">
                              {guest.displayName}
                            </Link>
                          </h2>
                          <p className="text-body-sm text-fg-muted">
                            {guest.city ? `${guest.city}, ` : ""}
                            {guest.countryCode} · Member since{" "}
                            {new Date(guest.memberSince).getFullYear()}
                          </p>
                        </div>
                      </div>

                      <div className="text-right">
                        <p className="text-h3 text-fg tnum">
                          {formatMoney(booking.hostPayoutMinor, booking.currency)}
                        </p>
                        <p className="text-body-sm text-fg-muted">your payout</p>
                        <p className="text-body-sm text-fg-subtle tnum">
                          {formatMoney(booking.totalMinor, booking.currency)} guest total
                        </p>
                      </div>
                    </div>

                    <dl className="mt-4 grid gap-x-6 gap-y-3 border-t border-border-subtle pt-4 text-body-sm sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <dt className="text-fg-muted">Property</dt>
                        <dd className="flex items-center gap-1.5 font-medium text-fg">
                          <MapPin className="size-3.5 shrink-0 text-fg-muted" aria-hidden />
                          <span className="truncate">{property.title}</span>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-fg-muted">Dates</dt>
                        <dd className="font-medium text-fg tnum">
                          {formatDateRange(booking.checkIn, booking.checkOut, "en-GB")} ·{" "}
                          {booking.nights}n
                        </dd>
                      </div>
                      <div>
                        <dt className="text-fg-muted">Room</dt>
                        <dd className="font-medium text-fg">
                          {unit.name}
                          {booking.instanceLabel && ` · ${booking.instanceLabel}`}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline-flex items-center gap-1 text-fg-muted">
                          <Users className="size-3.5" aria-hidden /> Guests
                        </dt>
                        <dd className="font-medium text-fg tnum">
                          {booking.adults} adult{booking.adults === 1 ? "" : "s"}
                          {booking.children > 0 && `, ${booking.children} child${booking.children === 1 ? "" : "ren"}`}
                        </dd>
                      </div>
                    </dl>

                    {/* ------------------------------------- guest contact */}
                    <div className="mt-4 rounded-lg bg-bg-subtle p-3">
                      {contactVisible ? (
                        <dl className="flex flex-wrap gap-x-6 gap-y-1.5 text-body-sm">
                          <div className="flex items-center gap-1.5">
                            <Mail className="size-3.5 text-fg-muted" aria-hidden />
                            <dd className="font-medium text-fg">{guest.email}</dd>
                          </div>
                          {guest.phone && (
                            <div className="flex items-center gap-1.5">
                              <Phone className="size-3.5 text-fg-muted" aria-hidden />
                              <dd className="font-medium text-fg">{guest.phone}</dd>
                            </div>
                          )}
                        </dl>
                      ) : (
                        <p className="text-body-sm text-fg-muted">
                          {checkedIn
                            ? "Contact details are hidden now that the stay has ended."
                            : `Contact details unlock 48 hours before check-in${daysToArrival > 2 ? ` — in ${daysToArrival - 2} days` : ""}. Use messages until then.`}
                        </p>
                      )}
                    </div>

                    {booking.guestMessage && (
                      <blockquote className="mt-3 border-l-2 border-border pl-3 text-body-sm text-fg-muted">
                        “{booking.guestMessage}”
                      </blockquote>
                    )}

                    {booking.specialRequests && (
                      <p className="mt-3 rounded-lg bg-info-bg px-3 py-2 text-body-sm text-info-fg">
                        <strong>Special request:</strong> {booking.specialRequests}
                      </p>
                    )}

                    <div className="mt-4 flex flex-wrap gap-2">
                      {isPending ? (
                        /**
                         * The real decision.
                         *
                         * These were two buttons with no handler, under a
                         * hardcoded deadline — a host could not answer a
                         * request at all, and the date they were given to
                         * answer by was a string in the source.
                         */
                        <RequestDecision
                          bookingRef={booking.ref}
                          bookingId={booking.id}
                          respondBy={booking.hostRespondBy ?? null}
                        />
                      ) : (
                        <>
                          <Button size="sm" variant="secondary" asChild>
                            <Link href={`/host/reservations/${booking.ref}`}>Full details</Link>
                          </Button>
                          <Button size="sm" variant="ghost" asChild>
                            <Link href={`/host/inbox?booking=${booking.id}`}>Message guest</Link>
                          </Button>
                          {booking.status === "confirmed" && (
                            <Button size="sm" variant="ghost" asChild>
                              <Link href={`/host/reservations/${booking.ref}/cancel`} className="text-danger-fg">
                                Cancel
                              </Link>
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </DashboardShell>
  );
}

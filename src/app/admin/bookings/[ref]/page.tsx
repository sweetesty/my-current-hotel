import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { AlertTriangle, ArrowLeft, Home, Receipt, User as UserIcon } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { formatDate, formatMoney } from "@/lib/format";
import { getAllDisputes } from "@/server/queries/admin";
import { getBookingByRef } from "@/server/queries/bookings";
import { getPropertyById } from "@/server/queries/properties";
import { getPublicProfile, requireMyProfile } from "@/server/queries/profiles";
import { STATUS_TONE } from "../page";

type Props = { params: Promise<{ ref: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { ref } = await params;
  return { title: `${ref} · Bookings`, robots: { index: false, follow: false } };
}

/**
 * One reservation, from both sides.
 *
 * This is the page a support agent opens with a guest on the phone, so it
 * leads with the money and the status timeline rather than with the listing
 * marketing copy. The price breakdown is shown in full because "why was I
 * charged this" is the single most common question it has to answer.
 */
export default async function AdminBookingDetailPage({ params }: Props) {
  const { ref } = await params;
  const booking = await getBookingByRef(ref);
  if (!booking) notFound();

  const admin = await requireMyProfile();
  const property = await getPropertyById(booking.propertyId);
  const guest = (await getPublicProfile(booking.guestId)) ?? undefined;
  const host = (await getPublicProfile(booking.hostId)) ?? undefined;
  // Filtered from the platform list rather than queried per booking: an admin
  // opening one reservation does not warrant its own round trip for a table
  // that is small and already fetched elsewhere in the console.
  const disputes = (await getAllDisputes()).filter((d) => d.bookingId === booking.id);

  const lines = booking.breakdown.lines.filter((l) => l.kind !== "total");

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title={booking.ref}
      subtitle={property?.title ?? "Unknown property"}
    >
      <div className="space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href="/admin/bookings">Back to bookings</Link>
        </Button>

        {disputes.length > 0 && (
          <Alert tone="danger" icon={AlertTriangle} title="Open dispute on this booking">
            Any payout covering this reservation is automatically on hold until the dispute is
            resolved — see <Link href="/admin/finance/disputes" className="underline underline-offset-4">disputes</Link>.
          </Alert>
        )}

        {/* ---------------------------------------------------------- status */}
        <Card>
          <div className="flex flex-wrap items-center gap-3 p-5">
            <Badge tone={STATUS_TONE[booking.status]}>{booking.status.replace(/_/g, " ")}</Badge>
            <Badge tone={booking.paymentStatus === "succeeded" ? "success" : booking.paymentStatus === "disputed" || booking.paymentStatus === "failed" ? "danger" : "warning"}>
              payment {booking.paymentStatus.replace(/_/g, " ")}
            </Badge>
            <span className="text-body-sm text-fg-muted">
              Booked {formatDate(booking.createdAt, "en-GB")}
              {booking.confirmedAt && ` · confirmed ${formatDate(booking.confirmedAt, "en-GB")}`}
              {booking.cancelledAt && ` · cancelled ${formatDate(booking.cancelledAt, "en-GB")}`}
            </span>
          </div>

          {booking.cancellationReason && (
            <p className="border-t border-border-subtle px-5 py-4 text-body-sm text-fg-muted">
              <span className="font-medium text-fg">Cancellation reason </span>
              ({booking.cancelledBy}): {booking.cancellationReason}
            </p>
          )}
        </Card>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* ------------------------------------------------------- parties */}
          <Card>
            <CardHeader title="Parties" />
            <ul className="divide-y divide-border-subtle">
              <Party label="Guest" icon={UserIcon} user={guest} />
              <Party label="Host" icon={UserIcon} user={host} />
              <li className="flex items-start gap-3 p-5">
                <Home className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-caption uppercase tracking-wide text-fg-subtle">Property</p>
                  {property ? (
                    <>
                      <Link href={`/rooms/${property.slug}`} className="text-body font-medium text-fg hover:text-brand">
                        {property.title}
                      </Link>
                      <p className="text-body-sm text-fg-muted">
                        {property.city}, {property.countryCode}
                      </p>
                      <Link
                        href={`/admin/moderation/listings/${property.id}`}
                        className="text-body-sm text-brand underline-offset-4 hover:underline"
                      >
                        Open in moderation
                      </Link>
                    </>
                  ) : (
                    <p className="text-body-sm text-fg-subtle">Unknown property</p>
                  )}
                </div>
              </li>
            </ul>
          </Card>

          {/* ---------------------------------------------------------- stay */}
          <Card>
            <CardHeader title="Stay" />
            <dl className="divide-y divide-border-subtle">
              <Row label="Check in" value={formatDate(booking.checkIn, "en-GB")} />
              <Row label="Check out" value={formatDate(booking.checkOut, "en-GB")} />
              <Row label="Nights" value={String(booking.nights)} />
              <Row
                label="Guests"
                value={[
                  `${booking.adults} adult${booking.adults === 1 ? "" : "s"}`,
                  booking.children ? `${booking.children} children` : null,
                  booking.infants ? `${booking.infants} infants` : null,
                ].filter(Boolean).join(", ")}
              />
              <Row label="Rooms" value={String(booking.rooms)} />
              <Row label="Cancellation policy" value={booking.cancellationTier.replace(/_/g, " ")} />
            </dl>
          </Card>
        </div>

        {/* ------------------------------------------------------------ money */}
        <Card>
          <CardHeader
            title="Price breakdown"
            description="What the guest paid, and how it splits between host, platform and tax."
          />
          <dl className="divide-y divide-border-subtle">
            {lines.map((l) => (
              <Row
                key={l.key}
                label={l.label}
                detail={l.detail}
                value={`${l.kind === "discount" ? "−" : ""}${formatMoney(Math.abs(l.amountMinor), booking.currency)}`}
              />
            ))}
            <Row label="Guest total" value={formatMoney(booking.totalMinor, booking.currency)} strong />
            <Row label="Host payout" value={formatMoney(booking.hostPayoutMinor, booking.currency)} />
            <Row label="Platform revenue" value={formatMoney(booking.platformRevenueMinor, booking.currency)} />
          </dl>
          <div className="flex flex-wrap gap-2 border-t border-border-subtle p-5">
            <Button variant="secondary" size="sm" leadingIcon={<Receipt aria-hidden />} asChild>
              <Link href="/admin/finance">Finance overview</Link>
            </Button>
            <Button variant="secondary" size="sm" asChild>
              <Link href="/admin/finance/payouts">Payouts</Link>
            </Button>
          </div>
        </Card>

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
      </div>
    </DashboardShell>
  );
}

function Party({
  label,
  icon: Icon,
  user,
}: {
  label: string;
  icon: typeof UserIcon;
  user: { id: string; displayName: string; email: string } | undefined;
}) {
  return (
    <li className="flex items-start gap-3 p-5">
      <Icon className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-caption uppercase tracking-wide text-fg-subtle">{label}</p>
        {user ? (
          <>
            <Link href={`/admin/users/${user.id}`} className="text-body font-medium text-fg hover:text-brand">
              {user.displayName}
            </Link>
            <p className="truncate text-body-sm text-fg-muted">{user.email}</p>
          </>
        ) : (
          <p className="text-body-sm text-fg-subtle">Unknown</p>
        )}
      </div>
    </li>
  );
}

function Row({
  label,
  value,
  detail,
  strong,
}: {
  label: string;
  value: string;
  detail?: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 py-3">
      <dt className={strong ? "text-body font-semibold text-fg" : "text-body-sm text-fg-muted"}>
        {label}
        {detail && <span className="block text-body-sm text-fg-subtle">{detail}</span>}
      </dt>
      <dd className={strong ? "text-body font-semibold text-fg tnum" : "text-body-sm text-fg tnum"}>{value}</dd>
    </div>
  );
}

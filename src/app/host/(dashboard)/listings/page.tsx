import Link from "next/link";
import type { Metadata } from "next";
import {
  AlertTriangle, BedDouble, Eye, Home, MapPin, Pencil, Plus, Star, Users,
} from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Badge, PropertyStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Rating } from "@/components/ui/rating";
import { SafeImage } from "@/components/ui/safe-image";
import { PROPERTY_TYPE_BY_KEY } from "@/lib/data/taxonomy";
import { formatMoney } from "@/lib/format";
import type { Property } from "@/lib/data/types";
import { getMyProperties } from "@/server/queries/properties";
import { getBookingsForProperty, getMyReservations } from "@/server/queries/bookings";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Listings", robots: { index: false, follow: false } };

/**
 * Publish readiness, computed from a declarative rule set so the host can see
 * exactly what is blocking submission rather than a vague "incomplete".
 */
function readiness(property: Property) {
  const checks = [
    { label: "At least 6 photos", ok: property.photos.length >= 6 },
    { label: "Description of 200+ characters", ok: property.description.length >= 200 },
    { label: "Location set", ok: !!property.lat && !!property.lng },
    { label: "At least 5 amenities", ok: property.amenityKeys.length >= 5 },
    { label: "Nightly rate set", ok: property.units.every((u) => u.baseNightlyMinor > 0) },
    { label: "Capacity configured", ok: property.maxOccupancy > 0 },
  ];
  const done = checks.filter((c) => c.ok).length;
  return { checks, done, total: checks.length, pct: (done / checks.length) * 100 };
}

export default async function HostListingsPage() {
  const host = await requireMyProfile();

  // Grouped by property so each listing row reads from memory.
  const bookingsByProperty = (await getMyReservations()).reduce<
    Record<string, Awaited<ReturnType<typeof getMyReservations>>>
  >((grouped, booking) => {
    (grouped[booking.propertyId] ??= []).push(booking);
    return grouped;
  }, {});
  const properties = await getMyProperties();

  const needsWork = properties.filter((p) =>
    ["draft", "changes_requested", "pending_review"].includes(p.status),
  );

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Your listings"
      subtitle={`${properties.filter((p) => p.status === "published").length} live · ${properties.length} total`}
      actions={
        <Button asChild leadingIcon={<Plus aria-hidden />}>
          <Link href="/host/listings/new">New listing</Link>
        </Button>
      }
    >
      {needsWork.length > 0 && (
        <Alert
          tone="warning"
          title={`${needsWork.length} listing${needsWork.length === 1 ? "" : "s"} not live`}
          icon={AlertTriangle}
          className="mb-6"
        >
          Listings in draft or awaiting changes don&apos;t appear in search and can&apos;t take
          bookings.
        </Alert>
      )}

      {properties.length === 0 ? (
        <EmptyState
          icon={Home}
          title="No listings yet"
          description="Add your first property. The editor saves as you go, so you can stop and come back whenever."
          primaryAction={{ label: "Create a listing", href: "/host/listings/new" }}
          secondaryAction={{ label: "How hosting works", href: "/host" }}
        />
      ) : (
        <ul className="space-y-4">
          {properties.map((property) => {
            const ready = readiness(property);
            const bookings = (bookingsByProperty[property.id] ?? []);
            const upcoming = bookings.filter((b) => ["confirmed", "in_stay"].includes(b.status)).length;
            const typeLabel = PROPERTY_TYPE_BY_KEY[property.propertyType]?.label;
            const rooms = property.units.reduce((n, u) => n + u.instanceCount, 0);

            return (
              <li key={property.id}>
                <Card>
                  <div className="flex flex-col gap-4 p-4 sm:flex-row">
                    <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-lg bg-bg-muted sm:aspect-auto sm:h-36 sm:w-52">
                      {property.photos[0] && (
                        <SafeImage
                          src={property.photos[0].url}
                          alt={property.photos[0].alt}
                          fill
                          sizes="(max-width: 640px) 100vw, 208px"
                          className="object-cover"
                          wrapperClassName="absolute inset-0"
                        />
                      )}
                      <span className="absolute bottom-2 right-2 rounded-full bg-black/65 px-2 py-0.5 text-caption text-white tnum">
                        {property.photos.length} photos
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="mb-1.5 flex flex-wrap items-center gap-2">
                            <PropertyStatusBadge status={property.status} size="sm" />
                            <Badge tone="outline" size="sm">{typeLabel}</Badge>
                            {property.bookingMode === "instant" && (
                              <Badge tone="brand" size="sm">Instant book</Badge>
                            )}
                          </div>
                          <h2 className="text-h3">
                            <Link href={`/host/listings/${property.id}`} className="hover:text-brand">
                              {property.title}
                            </Link>
                          </h2>
                          <p className="mt-1 flex items-center gap-1.5 text-body-sm text-fg-muted">
                            <MapPin className="size-3.5" aria-hidden />
                            {property.neighbourhood ? `${property.neighbourhood}, ` : ""}
                            {property.city}, {property.country}
                          </p>
                        </div>

                        <div className="text-right">
                          <p className="text-h3 text-fg tnum">
                            {formatMoney(property.minNightlyMinor, property.currency)}
                          </p>
                          <p className="text-body-sm text-fg-muted">per night</p>
                        </div>
                      </div>

                      <ul className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-body-sm text-fg-muted">
                        <li className="inline-flex items-center gap-1.5 tnum">
                          <BedDouble className="size-3.5" aria-hidden />
                          {property.units.length} room type{property.units.length === 1 ? "" : "s"} · {rooms} room{rooms === 1 ? "" : "s"}
                        </li>
                        <li className="inline-flex items-center gap-1.5 tnum">
                          <Users className="size-3.5" aria-hidden />
                          Sleeps {property.maxOccupancy}
                        </li>
                        <li className="inline-flex items-center gap-1.5 tnum">
                          <Star className="size-3.5" aria-hidden />
                          {property.ratingCount > 0 ? (
                            <Rating value={property.ratingAvg} count={property.ratingCount} size="sm" />
                          ) : (
                            "No reviews yet"
                          )}
                        </li>
                        <li className="tnum">{upcoming} upcoming bookings</li>
                      </ul>

                      {/* --------------------------------- moderation feedback */}
                      {property.status === "changes_requested" && property.moderationNotes && (
                        <div className="mt-3 rounded-lg border-l-2 border-warning bg-warning-bg p-3">
                          <p className="mb-1.5 text-body-sm font-semibold text-warning-fg">
                            Changes requested by our review team
                          </p>
                          <ul className="space-y-1">
                            {property.moderationNotes.map((n) => (
                              <li key={n.reason} className="text-body-sm text-warning-fg">
                                <strong>{n.reason}:</strong> {n.detail}
                              </li>
                            ))}
                          </ul>
                          <Button size="sm" className="mt-3" asChild>
                            <Link href={`/host/listings/${property.id}/moderation`}>
                              Fix and resubmit
                            </Link>
                          </Button>
                        </div>
                      )}

                      {/* --------------------------------------- readiness bar */}
                      {property.status !== "published" && property.status !== "changes_requested" && (
                        <div className="mt-3">
                          <div className="mb-1.5 flex items-center justify-between gap-3">
                            <span className="text-body-sm text-fg-muted">
                              Ready to publish — {ready.done} of {ready.total} complete
                            </span>
                            <span className="text-body-sm font-semibold text-fg tnum">
                              {ready.pct.toFixed(0)}%
                            </span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-bg-muted">
                            <div
                              className="h-full rounded-full bg-brand transition-[width] duration-500"
                              style={{ width: `${ready.pct}%` }}
                            />
                          </div>
                          {ready.done < ready.total && (
                            <p className="mt-1.5 text-body-sm text-fg-subtle">
                              Still needed: {ready.checks.filter((c) => !c.ok).map((c) => c.label).join(", ")}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="mt-4 flex flex-wrap gap-2">
                        <Button size="sm" variant="secondary" asChild leadingIcon={<Pencil aria-hidden />}>
                          <Link href={`/host/listings/${property.id}`}>Edit</Link>
                        </Button>
                        <Button size="sm" variant="ghost" asChild>
                          <Link href={`/host/listings/${property.id}/pricing`}>Pricing</Link>
                        </Button>
                        <Button size="sm" variant="ghost" asChild>
                          <Link href={`/host/calendar?property=${property.id}`}>Calendar</Link>
                        </Button>
                        {property.status === "published" && (
                          <Button size="sm" variant="ghost" asChild leadingIcon={<Eye aria-hidden />}>
                            <Link href={`/rooms/${property.slug}`}>View live</Link>
                          </Button>
                        )}
                      </div>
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

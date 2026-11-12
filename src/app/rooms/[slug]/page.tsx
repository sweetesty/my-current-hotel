import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import {
  Bath, BedDouble, Building2, MapPin, Maximize2, MessageSquare, ShieldCheck, Users,
} from "lucide-react";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { AmenityGrid, AmenityHighlights } from "@/components/property/amenity-grid";
import { PropertyLocationMap } from "@/components/property/location-map";
import { AreaInfoSection } from "@/components/property/area-info";
import { BookingWidget, MobileBookingBar } from "@/components/property/booking-widget";
import { Gallery } from "@/components/property/gallery";
import {
  FinePrint, PoliciesTable, PopularFacilities, PropertyFaq,
} from "@/components/property/policies-table";
import { ReviewsSection } from "@/components/property/reviews-section";
import { SectionNav } from "@/components/property/section-nav";
import { areaInfoFor } from "@/lib/data/area-info";
import { Badge, SuperhostBadge, VerificationBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Rating } from "@/components/ui/rating";
import { SafeImage } from "@/components/ui/safe-image";
import { availableUnits } from "@/lib/availability";
import { getPropertyBlockedDates } from "@/server/queries/availability";
import { approximateLocation, getPropertyBySlug, getPublishedPropertySlugs } from "@/server/queries/properties";
import { getReviewsForProperty } from "@/server/queries/reviews";
import { PROPERTY_TYPE_BY_KEY } from "@/lib/data/taxonomy";
import { getPublicProfile } from "@/server/queries/profiles";
import { addDays, formatMoney, formatNumber, toISODate } from "@/lib/format";
import { brand } from "@/lib/brand";
import { initials } from "@/lib/utils";

type Props = { params: Promise<{ slug: string }> };

/**
 * Prerender the published listings at build time.
 *
 * Reads the database now rather than a fixture array, so a newly published
 * listing is prerendered on the next build instead of needing a code change.
 * Listings published AFTER a build are still served — Next falls back to
 * rendering them on demand.
 */
export async function generateStaticParams() {
  return getPublishedPropertySlugs();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const property = await getPropertyBySlug(slug);

  /**
   * notFound(), not a "Listing not found" title.
   *
   * generateMetadata flushes the response head before the body renders, so a
   * notFound() in the page arrives after status 200 is already committed —
   * a soft 404. Returning a title here produced exactly that: the right UI
   * with the wrong status, which every crawler and uptime monitor reads as a
   * working page.
   */
  if (!property || property.status !== "published") notFound();

  return {
    title: property.title,
    description: property.summary,
    openGraph: {
      title: `${property.title} · ${brand.name}`,
      description: property.summary,
      images: property.photos[0] ? [{ url: property.photos[0].url }] : undefined,
    },
  };
}

export default async function ListingPage({ params }: Props) {
  const { slug } = await params;
  const property = await getPropertyBySlug(slug);

  // Unpublished listings are not reachable by URL. This is the UI mirror of the
  // RLS policy, not the enforcement — an anonymous reader never receives the
  // row in the first place, so this branch is belt-and-braces for a host or
  // admin who CAN read it but should not see it at a public URL.
  if (!property || property.status !== "published") notFound();

  /**
   * Nights already taken, per room type — what the date picker greys out.
   *
   * A year ahead: far enough to cover any stay the picker can reach, and
   * bounded so a listing with many rooms cannot turn one page render into an
   * unbounded scan. The window starts today because a date in the past is
   * already refused for a different reason.
   */
  const blockedWindowFrom = toISODate(new Date());
  const blockedWindowTo = toISODate(addDays(new Date(), 365));
  const blockedDatesByUnit = await getPropertyBlockedDates(
    property.units.map((u) => u.id),
    blockedWindowFrom,
    blockedWindowTo,
  );

  // Both independent of each other, so they run concurrently rather than
  // adding two sequential round trips to the page's critical path.
  /**
   * The coordinates come from a SEPARATE call, not from the property row.
   *
   * toProperty() deliberately leaves lat/lng at 0 because the raw geography
   * columns are not selectable — the exact point needs a confirmed booking,
   * and even the jittered one is released only through an RPC. Passing the
   * property's own lat/lng to the map is what put this listing in the Gulf of
   * Guinea: 0,0 is a real place, and it is the ocean.
   */
  const [host, reviews, coords] = await Promise.all([
    getPublicProfile(property.hostId),
    getReviewsForProperty(property.id),
    approximateLocation(property.id),
  ]);
  const typeMeta = PROPERTY_TYPE_BY_KEY[property.propertyType];
  const units = availableUnits(property, null);
  const mainUnit = property.units[0]!;
  const area = areaInfoFor(property.city);

  // Only advertise a section in the nav if it is actually on the page.
  const navSections = [
    "overview",
    ...(property.units.length > 1 ? ["rooms"] : []),
    "facilities",
    "location",
    ...(reviews.length > 0 ? ["reviews"] : []),
    "policies",
  ];


  return (
    <>
      <SiteHeader variant="search" />

      <main id="main" className="pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-0">
        <div className="mx-auto max-w-[1320px] px-4 pt-6 sm:px-6">
          {/* ---------------------------------------------------- breadcrumb */}
          <nav aria-label="Breadcrumb" className="mb-4">
            <ol className="flex flex-wrap items-center gap-1.5 text-body-sm text-fg-muted">
              <li><Link href="/" className="hover:text-fg">Home</Link></li>
              <li aria-hidden>/</li>
              <li>
                <Link href={`/search?place=${property.country.toLowerCase()}`} className="hover:text-fg">
                  {property.country}
                </Link>
              </li>
              <li aria-hidden>/</li>
              <li>
                <Link href={`/search?place=${property.city.toLowerCase()}`} className="hover:text-fg">
                  {property.city}
                </Link>
              </li>
              <li aria-hidden>/</li>
              <li className="truncate text-fg" aria-current="page">{property.title}</li>
            </ol>
          </nav>

          {/* --------------------------------------------------------- title */}
          <header className="mb-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="outline" size="sm">{typeMeta?.label}</Badge>
              {host?.isSuperhost && <SuperhostBadge />}
              {property.bookingMode === "instant" && (
                <Badge tone="brand" size="sm">Instant book</Badge>
              )}
            </div>
            <h1 className="mt-2.5 text-h1">{property.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-body text-fg-muted">
              <Rating value={property.ratingAvg} count={property.ratingCount} />
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" aria-hidden />
                {property.neighbourhood ? `${property.neighbourhood}, ` : ""}
                {property.city}, {property.country}
              </span>
            </div>
          </header>

          <Gallery photos={property.photos} title={property.title} />
        </div>

        <SectionNav available={navSections} />

        <div className="mx-auto max-w-[1320px] px-4 sm:px-6">
          {/* ------------------------------------------------- content + card */}
          <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_380px] lg:gap-12">
            <div className="min-w-0 space-y-10">
              {/* ------------------------------------------------- summary */}
              <section id="overview" className="scroll-mt-32">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border-subtle pb-6">
                  <div>
                    <h2 className="text-h2">
                      {typeMeta?.label} hosted by {host?.givenName}
                    </h2>
                    <ul className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-body text-fg-muted">
                      <li className="inline-flex items-center gap-1.5 tnum">
                        <Users className="size-4" aria-hidden /> {property.maxOccupancy} guests
                      </li>
                      {mainUnit.bedrooms > 0 && (
                        <li className="inline-flex items-center gap-1.5 tnum">
                          <BedDouble className="size-4" aria-hidden /> {mainUnit.bedrooms} bedroom
                          {mainUnit.bedrooms === 1 ? "" : "s"}
                        </li>
                      )}
                      <li className="inline-flex items-center gap-1.5 tnum">
                        <Bath className="size-4" aria-hidden /> {mainUnit.bathrooms} bathroom
                        {mainUnit.bathrooms === 1 ? "" : "s"}
                      </li>
                      {mainUnit.sizeSqm && (
                        <li className="inline-flex items-center gap-1.5 tnum">
                          <Maximize2 className="size-4" aria-hidden /> {mainUnit.sizeSqm} m²
                        </li>
                      )}
                    </ul>
                  </div>
                  {host && (
                    <Link href={`/hosts/${host.id}`} className="flex items-center gap-3">
                      <span className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-subtle font-semibold text-brand-subtle-fg">
                        <SafeImage
                          src={host.avatarUrl}
                          alt=""
                          fill
                          sizes="48px"
                          className="object-cover"
                          wrapperClassName="absolute inset-0"
                        />
                        <span className="sr-only">{initials(host.displayName)}</span>
                      </span>
                    </Link>
                  )}
                </div>
              </section>

              {/* --------------------------------------------- highlights */}
              <section>
                <AmenityHighlights amenityKeys={property.amenityKeys} />
              </section>

              {/* ------------------------------------- popular facilities */}
              <section className="rounded-xl border border-border-subtle bg-bg-subtle p-5">
                <h2 className="mb-3 text-h3">Most popular facilities</h2>
                <PopularFacilities amenityKeys={property.amenityKeys} />
              </section>

              {/* -------------------------------------------- description */}
              <section className="border-t border-border-subtle pt-10">
                <h2 className="mb-4 text-h2">About this place</h2>
                <div className="prose-measure space-y-4 text-body-lg text-fg">
                  {property.description.split("\n\n").map((para, i) => (
                    <p key={i}>{para}</p>
                  ))}
                </div>
              </section>

              {/* -------------------------------------------- room types */}
              {property.units.length > 1 && (
                <section id="rooms" className="scroll-mt-32 border-t border-border-subtle pt-10">
                  <h2 className="mb-1 text-h2">Choose your room</h2>
                  <p className="mb-5 text-body text-fg-muted">
                    {formatNumber(property.units.reduce((n, u) => n + u.instanceCount, 0))} rooms across{" "}
                    {property.units.length} types. Rates shown are per night before taxes and fees.
                  </p>
                  <div className="overflow-hidden rounded-xl border border-border">
                    <table className="w-full text-left">
                      <caption className="sr-only">Available room types and rates</caption>
                      <thead className="bg-bg-subtle">
                        <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                          <th scope="col" className="px-4 py-3 font-semibold">Room type</th>
                          <th scope="col" className="hidden px-4 py-3 font-semibold sm:table-cell">Sleeps</th>
                          <th scope="col" className="hidden px-4 py-3 font-semibold md:table-cell">Beds</th>
                          <th scope="col" className="px-4 py-3 text-right font-semibold">Per night</th>
                          <th scope="col" className="px-4 py-3"><span className="sr-only">Select</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle">
                        {units.map(({ unit, availability }) => (
                          <tr key={unit.id} className="align-middle">
                            <th scope="row" className="px-4 py-4 font-normal">
                              <span className="block text-body font-semibold text-fg">{unit.name}</span>
                              <span className="block text-body-sm text-fg-muted">
                                {unit.sizeSqm ? `${unit.sizeSqm} m² · ` : ""}
                                {unit.bathrooms} bathroom{unit.bathrooms === 1 ? "" : "s"}
                              </span>
                              {availability.available && availability.instancesLeft <= 3 && (
                                <span className="mt-1 inline-block text-body-sm font-medium text-warning-fg">
                                  Only {availability.instancesLeft} left
                                </span>
                              )}
                            </th>
                            <td className="hidden px-4 py-4 text-body text-fg-muted sm:table-cell tnum">
                              {unit.maxOccupancy}
                            </td>
                            <td className="hidden px-4 py-4 text-body text-fg-muted md:table-cell">
                              {unit.bedConfiguration
                                .flatMap((r) => r.beds.map((b) => `${b.count} ${b.type}`))
                                .join(", ")}
                            </td>
                            <td className="px-4 py-4 text-right text-body font-semibold text-fg tnum">
                              {formatMoney(unit.baseNightlyMinor, property.currency)}
                            </td>
                            <td className="px-4 py-4 text-right">
                              <Button size="sm" variant="secondary" asChild>
                                <a href={`#booking`}>Select</a>
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* -------------------------------------------- amenities */}
              <section id="facilities" className="scroll-mt-32 border-t border-border-subtle pt-10">
                <h2 className="mb-5 text-h2">What this place offers</h2>
                <AmenityGrid amenityKeys={property.amenityKeys} />

                {/*
                  * What the host added themselves.
                  *
                  * Shown apart from the grid above, and without icons,
                  * because they are words rather than taxonomy keys — there
                  * is no icon to pick and nothing to filter on. Saying "Also
                  * at this place" is honest about that difference instead of
                  * dressing free text up as a checked fact.
                  */}
                {property.customAmenities && property.customAmenities.length > 0 && (
                  <div className="mt-6 border-t border-border-subtle pt-5">
                    <h3 className="mb-3 text-h3">Also at this place</h3>
                    <ul className="flex flex-wrap gap-2">
                      {property.customAmenities.map((label) => (
                        <li
                          key={label}
                          className="rounded-full border border-border bg-bg-subtle px-3.5 py-1.5 text-body-sm text-fg"
                        >
                          {label}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-body-sm text-fg-subtle">
                      Described by the host.
                    </p>
                  </div>
                )}
              </section>

              {/* -------------------------------------------- location */}
              <section id="location" className="scroll-mt-32 border-t border-border-subtle pt-10">
                <h2 className="mb-2 text-h2">Where you&apos;ll be</h2>
                <p className="mb-5 text-body text-fg-muted">
                  {property.neighbourhood ? `${property.neighbourhood}, ` : ""}
                  {property.city}, {property.country}
                </p>

                {/*
                  No coordinates, no map. There is deliberately no 0,0
                  fallback: those are valid coordinates in the Gulf of Guinea,
                  so a default would silently show every listing floating in
                  the ocean rather than showing nothing.
                */}
                {coords && (
                  <div className="mb-5">
                    <PropertyLocationMap
                      lat={coords.lat}
                      lng={coords.lng}
                      label={`${property.neighbourhood ?? property.city}, ${property.country}`}
                    />
                  </div>
                )}

                {property.neighbourhoodDescription && (
                  <div className="prose-measure space-y-3 text-body text-fg">
                    <p>{property.neighbourhoodDescription}</p>
                    {property.gettingAround && (
                      <>
                        <h3 className="text-h3 pt-2">Getting around</h3>
                        <p>{property.gettingAround}</p>
                      </>
                    )}
                  </div>
                )}
              </section>

              {/* -------------------------------------------- area info */}
              {area && (
                <section className="border-t border-border-subtle pt-10">
                  <h2 className="mb-1 text-h2">What&apos;s around</h2>
                  <p className="mb-6 text-body text-fg-muted">
                    Landmarks, food, transport and airports near {property.city}.
                  </p>
                  <AreaInfoSection info={area} />
                </section>
              )}

              {/* -------------------------------------------- reviews */}
              <section id="reviews" className="scroll-mt-32 border-t border-border-subtle pt-10">
                <h2 className="mb-6 text-h2">
                  {property.ratingCount > 0
                    ? `${formatNumber(property.ratingCount)} reviews`
                    : "Reviews"}
                </h2>
                <ReviewsSection property={property} reviews={reviews} />
              </section>

              {/* -------------------------------------------- host */}
              {host && (
                <section className="border-t border-border-subtle pt-10">
                  <h2 className="mb-5 text-h2">Hosted by {host.givenName}</h2>
                  <div className="flex flex-col gap-5 rounded-xl border border-border-subtle bg-surface p-5 shadow-e1 sm:flex-row">
                    <div className="flex shrink-0 items-center gap-4 sm:flex-col sm:items-center sm:text-center">
                      <span className="relative flex size-20 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
                        <SafeImage
                          src={host.avatarUrl}
                          alt={host.displayName}
                          fill
                          sizes="80px"
                          className="object-cover"
                          wrapperClassName="absolute inset-0"
                        />
                      </span>
                      <div className="sm:mt-2">
                        <p className="text-body font-semibold text-fg">{host.displayName}</p>
                        <p className="text-body-sm text-fg-muted">
                          Hosting since {new Date(host.memberSince).getFullYear()}
                        </p>
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 space-y-4">
                      <div className="flex flex-wrap gap-2">
                        <VerificationBadge status={host.identityStatus} size="sm" />
                        {host.isSuperhost && <SuperhostBadge />}
                      </div>

                      {host.bio && <p className="text-body text-fg">{host.bio}</p>}

                      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-body-sm">
                        {host.responseRatePct != null && (
                          <div>
                            <dt className="text-fg-muted">Response rate</dt>
                            <dd className="font-semibold text-fg tnum">{host.responseRatePct}%</dd>
                          </div>
                        )}
                        {host.responseTimeMins != null && (
                          <div>
                            <dt className="text-fg-muted">Responds in</dt>
                            <dd className="font-semibold text-fg">
                              {host.responseTimeMins < 60
                                ? `${host.responseTimeMins} minutes`
                                : `${Math.round(host.responseTimeMins / 60)} hours`}
                            </dd>
                          </div>
                        )}
                        {host.languages && (
                          <div>
                            <dt className="text-fg-muted">Speaks</dt>
                            <dd className="font-semibold text-fg">{host.languages.join(", ")}</dd>
                          </div>
                        )}
                      </dl>

                      <div className="flex flex-wrap gap-3">
                        <Button variant="secondary" size="sm" asChild leadingIcon={<MessageSquare aria-hidden />}>
                          <Link href={`/messages/new?host=${host.id}&property=${property.id}`}>
                            Message host
                          </Link>
                        </Button>
                        <Button variant="ghost" size="sm" asChild leadingIcon={<Building2 aria-hidden />}>
                          <Link href={`/hosts/${host.id}`}>See their other places</Link>
                        </Button>
                      </div>

                      <p className="flex items-start gap-2 rounded-lg bg-bg-subtle p-3 text-body-sm text-fg-muted">
                        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                        Keep all communication and payment on {brand.name}. We can only protect
                        bookings made and paid through the platform.
                      </p>
                    </div>
                  </div>
                </section>
              )}

              {/* -------------------------------------------- policies */}
              <section id="policies" className="scroll-mt-32 border-t border-border-subtle pt-10">
                <h2 className="mb-1 text-h2">House rules &amp; policies</h2>
                <p className="mb-6 text-body text-fg-muted">
                  Everything that could surprise you at the door, stated before you book.
                </p>
                <PoliciesTable property={property} />
              </section>

              {/* ------------------------------------------- fine print */}
              <section className="border-t border-border-subtle pt-10">
                <FinePrint property={property} />
              </section>

              {/* -------------------------------------------------- FAQ */}
              <section className="border-t border-border-subtle pt-10">
                <h2 className="mb-5 text-h2">Common questions</h2>
                <PropertyFaq property={property} />
              </section>
            </div>

            {/* ------------------------------------------------ booking card */}
            <div id="booking" className="lg:relative">
              <div className="lg:sticky lg:top-24">
                <BookingWidget property={property} blockedDatesByUnit={blockedDatesByUnit} />
              </div>
            </div>
          </div>
        </div>
      </main>

      <MobileBookingBar property={property} />
      <SiteFooter />
    </>
  );
}

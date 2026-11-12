import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { publicStorageUrl } from "@/lib/storage";
import { createBuildClient } from "@/lib/supabase/build";
import type {
  BookingMode,
  CancellationTier,
  Property,
  PropertyCategory,
  PropertyStatus,
  PropertyTypeKey,
  Unit,
} from "@/lib/data/types";
import type { CurrencyCode } from "@/lib/format";

/**
 * Property reads, from Supabase.
 *
 * Returns the SAME `Property` shape the sample-data module returns, so a route
 * changes its import and nothing else. That is what makes each migration
 * reviewable: the page should render identically, and any visible difference
 * is a bug in this file rather than an intended redesign.
 *
 * `server-only` at the top: this module uses the RLS-enforcing server client
 * and must never be pulled into a client bundle, where its queries would run
 * with whatever session the browser happens to hold.
 *
 * RLS does the authorisation. These functions filter for correctness and
 * performance — not for security. Deleting every `.eq("status", "published")`
 * here would not expose a draft listing, because the policy on `properties`
 * already refuses it.
 */

/** One round trip: the listing, its text, its units, photos and amenities. */
const SELECT = `
  id, slug, host_id, status, booking_mode, country_code, city, neighbourhood, address_line1,
  postal_code, registration_number, currency, timezone, commission_rate_bps,
  check_in_from, check_out_by, min_nights, max_nights, house_rules,
  rating_avg, rating_count, min_nightly_minor, max_occupancy, popularity_score,
  submitted_at, reviewed_at, published_at, moderation_notes, created_at,
  property_types ( key, category ),
  cancellation_policies ( tier ),
  countries ( name ),
  regions ( name ),
  property_translations ( locale, title, summary, description, neighbourhood_description, getting_around ),
  property_photos ( id, storage_path, alt_text, sort_order, is_cover ),
  property_amenities ( amenities ( key ) ),
  property_custom_amenities ( label ),
  units (
    id, name, unit_type, max_adults, max_children, max_infants, max_occupancy,
    bedrooms, beds, bathrooms, size_sqm, bed_configuration, base_nightly_minor,
    weekend_nightly_minor, extra_guest_fee_minor, extra_guest_after,
    cleaning_fee_minor, security_deposit_minor, is_active, sort_order
  )
`;

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Rows → the `Property` the components expect.
 *
 * Supabase returns embedded relations as arrays even for a to-one
 * relationship, so each has to be unwrapped. Nullable columns become the
 * `undefined` the type uses, never `null` — a `null` would render as the
 * string "null" in a template.
 */
function toProperty(row: any): Property {
  // Locale fallback: the requested translation, else English, else whatever
  // exists. A listing with no translation at all would otherwise render a
  // blank title rather than an obvious gap.
  const translations: any[] = row.property_translations ?? [];
  const text = translations.find((t) => t.locale === "en") ?? translations[0] ?? {};

  const photos = (row.property_photos ?? [])
    .slice()
    .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((p: any) => ({
      id: p.id,
      /**
       * storage_path is a PATH, not a URL.
       *
       * Exactly the same mistake as profiles.avatar_path, and latent for the
       * same reason: every seeded listing stores an absolute https link to
       * stock photography, so the column looked like a URL until a host
       * actually uploaded a photo. Then next/image got `<uuid>/<uuid>.webp`
       * and threw `Failed to construct 'URL': Invalid URL`.
       *
       * publicStorageUrl passes absolute links through untouched, so both
       * kinds of row render.
       */
      url: publicStorageUrl("property-photos", p.storage_path),
      // alt_text is jsonb keyed by locale.
      alt: p.alt_text?.en ?? p.alt_text?.[Object.keys(p.alt_text ?? {})[0] ?? ""] ?? "",
      isCover: p.is_cover ?? false,
    }));

  const units: Unit[] = (row.units ?? [])
    .slice()
    .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((u: any) => ({
      id: u.id,
      propertyId: row.id,
      name: u.name,
      unitType: u.unit_type,
      maxAdults: u.max_adults,
      maxChildren: u.max_children ?? 0,
      maxOccupancy: u.max_occupancy,
      bedrooms: u.bedrooms ?? 0,
      beds: u.beds ?? 1,
      bathrooms: Number(u.bathrooms ?? 1),
      sizeSqm: u.size_sqm ?? undefined,
      bedConfiguration: u.bed_configuration ?? [],
      baseNightlyMinor: u.base_nightly_minor,
      weekendNightlyMinor: u.weekend_nightly_minor ?? undefined,
      cleaningFeeMinor: u.cleaning_fee_minor ?? 0,
      securityDepositMinor: u.security_deposit_minor ?? undefined,
      extraGuestFeeMinor: u.extra_guest_fee_minor ?? undefined,
      extraGuestAfter: u.extra_guest_after ?? undefined,
      // Populated by countUnitInstances() where a page needs it. Defaulting to
      // 1 keeps "only N left" honest rather than optimistic.
      instanceCount: u.instance_count ?? 1,
      photos: [],
      amenityKeys: [],
      isActive: u.is_active ?? true,
    }));

  return {
    id: row.id,
    slug: row.slug,
    hostId: row.host_id,
    title: text.title ?? "",
    summary: text.summary ?? "",
    description: text.description ?? "",
    neighbourhoodDescription: text.neighbourhood_description ?? undefined,
    gettingAround: text.getting_around ?? undefined,

    propertyType: (row.property_types?.key ?? "apartment") as PropertyTypeKey,
    category: (row.property_types?.category ?? "entire_place") as PropertyCategory,
    status: row.status as PropertyStatus,
    bookingMode: row.booking_mode as BookingMode,

    countryCode: row.country_code,
    country: row.countries?.name ?? row.country_code,
    city: row.city ?? "",
    region: row.regions?.name ?? undefined,
    neighbourhood: row.neighbourhood ?? undefined,
    addressLine1: row.address_line1 ?? "",
    postalCode: row.postal_code ?? undefined,
    registrationNumber: row.registration_number ?? undefined,

    /**
     * Coordinates are NOT selected here — and 0,0 is NOT a default, it is a
     * placeholder that callers MUST replace.
     *
     * `properties.location` is the exact address and is released only through
     * get_exact_location(), which requires a confirmed booking.
     * `approx_location` is the jittered point and comes from
     * get_approx_location() / get_approx_locations(). Neither column is
     * selectable, so there is nothing to put here.
     *
     * HOW TO USE THIS, because leaving it unread has now caused the same bug
     * twice — a listing adrift in the Gulf of Guinea, and then every search
     * pin stacked on the same spot there:
     *
     *   one listing  → approximateLocation(id), as the listing page does
     *   many         → getCatalogue(), which batches get_approx_locations()
     *
     * Both map components refuse to render 0,0 rather than drawing the ocean,
     * so the failure is now visible as "Map unavailable" instead of looking
     * like a broken map.
     */
    lat: 0,
    lng: 0,
    timezone: row.timezone ?? "Africa/Lagos",

    currency: row.currency as CurrencyCode,
    cancellationTier: (row.cancellation_policies?.tier ?? "moderate") as CancellationTier,
    commissionRateBps: row.commission_rate_bps ?? 1200,
    checkInFrom: row.check_in_from ?? "15:00",
    checkOutBy: row.check_out_by ?? "11:00",
    minNights: row.min_nights ?? 1,
    maxNights: row.max_nights ?? 365,

    photos,
    units,
    amenityKeys: (row.property_amenities ?? [])
      .map((pa: any) => pa.amenities?.key)
      .filter(Boolean),
    /**
     * Words the host added because the curated list had none. Kept separate
     * from amenityKeys all the way through: those are taxonomy keys that map
     * to an icon and a filter, these are free text that maps to neither.
     */
    customAmenities: (row.property_custom_amenities ?? []).map((c: any) => c.label),
    houseRules: row.house_rules ?? { pets: false, smoking: false, parties: false },

    ratingAvg: Number(row.rating_avg ?? 0),
    ratingCount: row.rating_count ?? 0,
    ratingBreakdown: {} as Property["ratingBreakdown"],

    minNightlyMinor:
      row.min_nightly_minor ??
      (units.length ? Math.min(...units.map((u) => u.baseNightlyMinor)) : 0),
    maxOccupancy: row.max_occupancy ?? units.reduce((a, u) => a + u.maxOccupancy, 0),

    popularityScore: Number(row.popularity_score ?? 0),

    submittedAt: row.submitted_at ?? undefined,
    reviewedAt: row.reviewed_at ?? undefined,
    moderationNotes: row.moderation_notes ?? undefined,
    publishedAt: row.published_at ?? undefined,
    createdAt: row.created_at ?? new Date().toISOString(),
  };
}

/* ------------------------------------------------------------- queries --- */

/**
 * Every published listing.
 *
 * `cache()` dedupes within one render pass, so a page and three components
 * asking for the catalogue cost one query rather than four.
 */
/**
 * Full properties by status, for the moderation queue.
 *
 * Returns complete Property objects rather than the summaries in
 * queries/admin.ts, because a moderator is reviewing READINESS — photos,
 * description, amenities, the pin — and a summary is exactly what they cannot
 * decide from.
 *
 * Admins reach every row through the admin policies; a non-admin calling this
 * gets back only their own listings, which is harmless.
 */
export const getPropertiesByStatus = cache(
  async (status: Property["status"]): Promise<Property[]> => {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("properties")
      .select(SELECT)
      .eq("status", status)
      .is("deleted_at", null)
      // Oldest first: a queue sorted newest-first leaves whoever has waited
      // longest waiting longer still.
      .order("submitted_at", { ascending: true, nullsFirst: false });

    if (error) throw new Error(`getPropertiesByStatus(${status}): ${error.message}`);
    return (data ?? []).map(toProperty);
  },
);

export const getPublishedProperties = cache(async (): Promise<Property[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("properties")
    .select(SELECT)
    .eq("status", "published")
    .is("deleted_at", null)
    .order("popularity_score", { ascending: false });

  if (error) throw new Error(`getPublishedProperties: ${error.message}`);
  return (data ?? []).map(toProperty);
});

/**
 * One host's published listings, for their public profile.
 *
 * That page called the propertiesByHost FIXTURE, so a real host's profile
 * showed a stranger's listings — or nothing, since no real uuid appears in
 * the demo data.
 *
 * Published and not deleted only: this is the public view, and a draft is
 * not something a guest should be able to reach by visiting a profile.
 */
export const getPublishedPropertiesByHost = cache(
  async (hostId: string): Promise<Property[]> => {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("properties")
      .select(SELECT)
      .eq("host_id", hostId)
      .eq("status", "published")
      .is("deleted_at", null)
      .order("popularity_score", { ascending: false });

    if (error) {
      console.error(`getPublishedPropertiesByHost(${hostId}):`, error.message);
      return [];
    }

    return (data ?? []).map(toProperty);
  },
);

export const getPropertyBySlug = cache(async (slug: string): Promise<Property | null> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("properties")
    .select(SELECT)
    .eq("slug", slug)
    .is("deleted_at", null)
    .maybeSingle();

  // PGRST116 is "no rows", which is a legitimate 404 rather than a failure.
  if (error && error.code !== "PGRST116") {
    throw new Error(`getPropertyBySlug(${slug}): ${error.message}`);
  }
  return data ? toProperty(data) : null;
});

export const getPropertyById = cache(async (id: string): Promise<Property | null> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("properties")
    .select(SELECT)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();

  if (error && error.code !== "PGRST116") {
    throw new Error(`getPropertyById(${id}): ${error.message}`);
  }
  return data ? toProperty(data) : null;
});

/**
 * Several listings at once, in the order the ids were given.
 *
 * For a saved list, which is a set of property ids and needs full Property
 * objects to render a card. One query rather than one per id — a list of
 * eight saved places would otherwise be eight round trips.
 *
 * Order is restored from the input because a saved list has a meaningful
 * order of its own and Postgres has no reason to honour it.
 */
export const getPropertiesByIds = cache(async (ids: string[]): Promise<Property[]> => {
  if (ids.length === 0) return [];

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("properties")
    .select(SELECT)
    .in("id", [...new Set(ids)])
    .is("deleted_at", null);

  if (error) throw new Error(`getPropertiesByIds: ${error.message}`);

  const byId = new Map((data ?? []).map((row) => [row.id as string, toProperty(row)]));

  /**
   * Missing ids are dropped, not faked.
   *
   * A listing can be unpublished or deleted after somebody saves it, and RLS
   * will simply not return it. The caller compares lengths to tell the guest
   * how many of their saved places are no longer available.
   */
  return ids.map((id) => byId.get(id)).filter((p): p is Property => Boolean(p));
});

/**
 * A host's own listings, every status.
 *
 * No host id argument: RLS scopes this to the caller. Accepting an id would
 * invite a caller to pass someone else's — the policy would refuse it, but an
 * API that looks like it takes a target is an API someone will try to abuse.
 */
/**
 * This host's properties, keyed by id.
 *
 * Exists because the dashboards render lists of BOOKINGS and need the
 * property for each row — a title, a city. The fixture layer had
 * `propertiesById[b.propertyId]`, a synchronous map lookup, and the
 * equivalent await cannot go where that did: these reads happen inside
 * `.map()` callbacks in JSX, which are synchronous.
 *
 * Resolving the lot once and indexing into it is also the right shape
 * regardless of syntax. Awaiting per row would be N queries where one does,
 * and `cache()` would hide that behind a dedupe rather than fix it.
 */
export const getMyPropertyMap = cache(async (): Promise<Record<string, Property>> => {
  const properties = await getMyProperties();
  return Object.fromEntries(properties.map((property) => [property.id, property]));
});

export const getMyProperties = cache(async (): Promise<Property[]> => {
  const supabase = await createClient();

  /**
   * Scoped to the caller. This filter was MISSING.
   *
   * The query selected every non-deleted property and leaned on RLS — but
   * the policy on properties deliberately allows anyone to read a PUBLISHED
   * listing, because that is what makes the catalogue public. So a host
   * opening their own calendar was handed every published property on the
   * platform: a host with no listings at all saw somebody else's Accra
   * guesthouse, priced in cedis, and could have blocked dates on it.
   *
   * RLS was doing exactly its job. "My properties" is a correctness
   * question, not a security one, and correctness has to be stated here.
   * Every host screen reads this — calendar, listings, earnings — so one
   * missing line put all of them on the wrong data.
   */
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub as string | undefined;
  if (!userId) return [];

  const { data, error } = await supabase
    .from("properties")
    .select(SELECT)
    .eq("host_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (error) throw new Error(`getMyProperties: ${error.message}`);
  return (data ?? []).map(toProperty);
});

/**
 * The approximate point for a listing's map — never the exact one.
 *
 * The precise location is gated behind get_exact_location(), which requires a
 * confirmed booking. See the note in toProperty().
 */
export const approximateLocation = cache(
  async (propertyId: string): Promise<{ lat: number; lng: number } | null> => {
    const supabase = await createClient();

    const { data, error } = await supabase
      .rpc("get_approx_location", { p_property_id: propertyId })
      .maybeSingle<{ lat: number; lng: number }>();

    if (error) return null;
    return data ?? null;
  },
);

/**
 * Slugs of published listings, for generateStaticParams.
 *
 * Uses a COOKIE-LESS client. generateStaticParams runs at build time with no
 * HTTP request, so the usual server client throws the moment it calls
 * cookies() — which is exactly what happened when this page was first
 * switched over.
 *
 * An anonymous client is not a workaround here, it is the correct tool: these
 * are the listings any visitor can see, so the anon role is precisely the
 * right authority to enumerate them with. Prerendering a page a signed-out
 * visitor could not open would be the bug.
 */
export async function getPublishedPropertySlugs(): Promise<{ slug: string }[]> {
  const supabase = createBuildClient();

  const { data, error } = await supabase
    .from("properties")
    .select("slug")
    .eq("status", "published")
    .is("deleted_at", null);

  if (error) {
    // A build must not fail because the database was briefly unreachable.
    // Returning nothing means Next renders these on demand instead, which is
    // slower for the first visitor and correct for everyone.
    console.error("getPublishedPropertySlugs:", error.message);
    return [];
  }
  return (data ?? []).map((row) => ({ slug: row.slug as string }));
}

/**
 * The exact pin, for somebody who has actually booked.
 *
 * get_exact_location() checks for a confirmed booking itself and returns
 * nothing otherwise, so this is safe to call from any page — the gate is in
 * the database, not in whoever remembered to check.
 *
 * Needed because toProperty() returns lat/lng as 0, deliberately: a property
 * read never carries precise coordinates. The trip page was therefore
 * offering "Directions" from a point in the Gulf of Guinea, or falling back
 * to geocoding a street name, which in Abuja can land a driver in the wrong
 * district entirely.
 */
export const exactLocation = cache(
  async (
    propertyId: string,
  ): Promise<{ lat: number; lng: number; address: string } | null> => {
    const supabase = await createClient();

    const { data, error } = await supabase
      .rpc("get_exact_location", { p_property: propertyId })
      .maybeSingle<{ lat: number; lng: number; address: string }>();

    if (error) {
      // Expected when the caller has no confirmed booking; the caller shows
      // the written address instead.
      return null;
    }

    return data ?? null;
  },
);

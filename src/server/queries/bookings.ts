import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { avatarUrl, publicStorageUrl } from "@/lib/storage";
import type { Booking, BookingStatus, CancellationTier, PaymentStatus, PriceBreakdown } from "@/lib/data/types";
import type { CurrencyCode } from "@/lib/format";

/**
 * Booking reads, from Supabase.
 *
 * Same `Booking` shape as src/lib/data/bookings, so a route swaps its import
 * and nothing else changes.
 *
 * None of these take a user id. RLS scopes every query to the caller — a
 * guest sees their own bookings, a host sees bookings against their own
 * properties, an admin sees everything. Accepting a target id would make the
 * API look like it can fetch someone else's; the policy would refuse, but an
 * interface that invites the attempt is one somebody will build on.
 */

/**
 * The booking columns, plus enough of the listing to RENDER one.
 *
 * TripCard looked the listing up with propertiesById[booking.propertyId] — the
 * FIXTURE map — so a real booking found nothing and the page died on
 * "Cannot read properties of undefined (reading 'units')". The trips page had
 * already been migrated; the card underneath it had not, which is the awkward
 * half-state a page-by-page migration passes through.
 *
 * Embedded in the same round trip rather than fetched per card: ten trips
 * would otherwise mean ten more queries, every one of them for data this join
 * already has in hand.
 *
 * No comments inside the string itself — PostgREST parses it as a column list,
 * and a stray backtick in a comment would end the template literal early.
 */
const SELECT = `
  id, booking_ref, property_id, unit_id, instance_id, guest_id, host_id,
  status, payment_status, check_in, check_out, nights,
  adults, children, infants, rooms,
  listing_currency, price_breakdown, total_minor, host_payout_minor,
  platform_revenue_minor, cancellation_policy_snapshot,
  guest_message, special_requests, arrival_time,
  hold_expires_at, host_respond_by, confirmed_at, checked_in_at, checked_out_at,
  cancelled_at, cancelled_by, cancellation_reason, refund_minor, created_at,
  properties (
    slug, city, neighbourhood, check_out_by,
    countries ( name ),
    property_translations ( locale, title ),
    property_photos ( storage_path, alt_text, is_cover, sort_order )
  ),
  units ( name )
`;

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The stored breakdown, normalised to the shape components render.
 *
 * There are TWO shapes in `bookings.price_breakdown`, and the trip page died
 * on `breakdown.lines.filter(...)` when it met the second:
 *
 *   the UI shape      { currency, nights, lines: [...], subtotalMinor, … }
 *   the pricing RPC's { nightly: [{date, minor}], cleaning, extra_guest,
 *                       service_fee, taxes, taxes_breakdown, discounts,
 *                       subtotal }
 *
 * The RPC's is the authoritative one — it is what the quote computed and what
 * the guest was charged against — but it is a record of the CALCULATION, not
 * a list of display rows. Converting it here means every booking read gets a
 * renderable breakdown, rather than each page guarding against a shape it did
 * not expect.
 *
 * Amounts are passed through untouched. Re-deriving a total from the parts
 * would risk showing a figure that differs from what was actually taken, so
 * `totalMinor` comes from the booking's own column.
 */
function toPriceBreakdown(
  raw: any,
  currency: CurrencyCode,
  nights: number,
  totals: { total: number; payout: number; platform: number },
): PriceBreakdown {
  const empty: PriceBreakdown = {
    currency,
    nights,
    nightlyAvgMinor: 0,
    lines: [],
    subtotalMinor: 0,
    discountsMinor: 0,
    feesMinor: 0,
    taxesMinor: 0,
    totalMinor: totals.total ?? 0,
    hostPayoutMinor: totals.payout ?? 0,
    platformRevenueMinor: totals.platform ?? 0,
  };

  if (!raw || typeof raw !== "object") return empty;

  // Already the UI shape — trust it and move on.
  if (Array.isArray(raw.lines)) return raw as PriceBreakdown;

  const nightly: { date: string; minor: number }[] = Array.isArray(raw.nightly) ? raw.nightly : [];
  const nightlyTotal = nightly.reduce((sum, n) => sum + Number(n.minor ?? 0), 0);
  const n = nightly.length || nights || 1;

  const num = (v: unknown) => Number(v ?? 0) || 0;
  const cleaning = num(raw.cleaning);
  const extraGuest = num(raw.extra_guest);
  const serviceFee = num(raw.service_fee);
  const taxes = num(raw.taxes);
  const discounts = num(raw.discounts);
  const subtotal = num(raw.subtotal) || nightlyTotal;

  const lines: PriceBreakdown["lines"] = [];

  if (nightlyTotal > 0) {
    lines.push({
      key: "nightly",
      label: "Room rate",
      // The per-night figure is an AVERAGE — nightly rates vary by weekday
      // and season, so "₦145,000 × 3 nights" is a summary, not an invoice line.
      detail: `${n} night${n === 1 ? "" : "s"}`,
      amountMinor: nightlyTotal,
      kind: "charge",
    });
  }
  if (extraGuest > 0) {
    lines.push({ key: "extra_guest", label: "Extra guest", amountMinor: extraGuest, kind: "charge" });
  }
  if (cleaning > 0) {
    lines.push({ key: "cleaning", label: "Cleaning fee", amountMinor: cleaning, kind: "fee" });
  }
  if (discounts > 0) {
    lines.push({ key: "discounts", label: "Discount", amountMinor: -discounts, kind: "discount" });
  }
  if (serviceFee > 0) {
    lines.push({
      key: "service_fee",
      label: "Service fee",
      detail: "Covers secure payment, support and our booking guarantee",
      amountMinor: serviceFee,
      kind: "fee",
    });
  }
  if (taxes > 0) {
    lines.push({ key: "taxes", label: "Taxes", amountMinor: taxes, kind: "tax" });
  }

  return {
    currency,
    nights: nights || n,
    nightlyAvgMinor: n > 0 ? Math.round(nightlyTotal / n) : 0,
    lines,
    subtotalMinor: subtotal,
    discountsMinor: discounts,
    feesMinor: cleaning + serviceFee + extraGuest,
    taxesMinor: taxes,
    totalMinor: totals.total ?? 0,
    hostPayoutMinor: totals.payout ?? 0,
    platformRevenueMinor: totals.platform ?? 0,
  };
}

function toBooking(row: any): Booking {
  /**
   * The embedded listing, flattened onto the booking for display.
   *
   * Kept as a handful of plain fields rather than a nested `property` object:
   * everything here is a label the card prints, and a partial Property would
   * invite somebody to pass it where a real one is expected.
   */
  const p = row.properties ?? {};
  const translations: any[] = p.property_translations ?? [];
  const text = translations.find((t) => t.locale === "en") ?? translations[0] ?? {};

  const photos = [...(p.property_photos ?? [])].sort(
    (a: any, b: any) =>
      Number(b.is_cover) - Number(a.is_cover) || (a.sort_order ?? 0) - (b.sort_order ?? 0),
  );
  const cover = photos[0];

  return {
    id: row.id,
    ref: row.booking_ref,

    propertySlug: p.slug ?? undefined,
    propertyTitle: text.title ?? undefined,
    propertyCity: p.city ?? undefined,
    propertyCountry: p.countries?.name ?? undefined,
    propertyNeighbourhood: p.neighbourhood ?? undefined,
    propertyCheckOutBy: p.check_out_by ?? undefined,
    propertyPhotoUrl: publicStorageUrl("property-photos", cover?.storage_path) || undefined,
    propertyPhotoAlt:
      cover?.alt_text?.en ??
      cover?.alt_text?.[Object.keys(cover?.alt_text ?? {})[0] ?? ""] ??
      "",
    unitName: row.units?.name ?? undefined,
    /**
     * Filled in by withHosts() after the rows come back, NOT by an embed.
     *
     * Embedding `profiles` here looked right and silently returned null:
     * profiles_select_self is `(id = auth.uid()) OR is_admin()`, so a guest
     * cannot read their host's row at all. PostgREST does not error on an
     * embed it is not allowed to see — it just hands back nothing, which is
     * how the receipt ended up printing "Hosted by —" with the host's name
     * sitting in the database the whole time.
     *
     * public_profiles is the view that exists for exactly this.
     */

    propertyId: row.property_id,
    unitId: row.unit_id,
    guestId: row.guest_id,
    hostId: row.host_id,

    status: row.status as BookingStatus,
    paymentStatus: row.payment_status as PaymentStatus,

    checkIn: row.check_in,
    checkOut: row.check_out,
    nights: row.nights,

    adults: row.adults,
    children: row.children ?? 0,
    infants: row.infants ?? 0,
    rooms: row.rooms ?? 1,

    currency: row.listing_currency as CurrencyCode,
    breakdown: toPriceBreakdown(
      row.price_breakdown,
      row.listing_currency as CurrencyCode,
      row.nights,
      {
        total: row.total_minor,
        payout: row.host_payout_minor,
        platform: row.platform_revenue_minor,
      },
    ),
    totalMinor: row.total_minor,
    hostPayoutMinor: row.host_payout_minor,
    platformRevenueMinor: row.platform_revenue_minor,

    // The policy is SNAPSHOT at booking time, not read live. A host changing
    // their policy later must not retroactively change what a guest agreed to.
    cancellationTier: (row.cancellation_policy_snapshot?.tier ?? "moderate") as CancellationTier,

    guestMessage: row.guest_message ?? undefined,
    specialRequests: row.special_requests ?? undefined,

    createdAt: row.created_at,
    confirmedAt: row.confirmed_at ?? undefined,
    hostRespondBy: row.host_respond_by ?? undefined,
    cancelledAt: row.cancelled_at ?? undefined,
    /**
     * The column stores WHO cancelled, as a uuid. The UI wants which SIDE, so
     * it is derived by comparing against the parties — which also means a
     * cancellation by an admin reads as "admin" rather than as a stray id.
     */
    cancelledBy: row.cancelled_by
      ? row.cancelled_by === row.guest_id
        ? "guest"
        : row.cancelled_by === row.host_id
          ? "host"
          : "admin"
      : undefined,
    cancellationReason: row.cancellation_reason ?? undefined,
  } as Booking;
}

/**
 * Fills in each booking's host name and photo from `public_profiles`.
 *
 * One query for the whole list rather than one per booking — a trips page
 * with ten stays across six hosts makes a single round trip.
 *
 * Failure here is non-fatal by design: a booking without its host's name
 * still shows the dates, the reference, the address and the price, and taking
 * the page down over a display label would be a far worse outcome than
 * rendering "your host".
 */
async function withHosts(bookings: Booking[]): Promise<Booking[]> {
  const hostIds = [...new Set(bookings.map((b) => b.hostId).filter(Boolean))];
  if (hostIds.length === 0) return bookings;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("public_profiles")
    .select("id, display_name, avatar_path")
    .in("id", hostIds);

  if (error) {
    console.error("withHosts:", error.message);
    return bookings;
  }

  const byId = new Map(
    (data ?? []).map((row) => [
      row.id as string,
      {
        // public_profiles exposes no given_name — the first word of the
        // display name is already public, so this discloses nothing new.
        given: (row.display_name ?? "").trim().split(/\s+/)[0] || undefined,
        avatar: avatarUrl(row.avatar_path as string | null) || undefined,
      },
    ]),
  );

  return bookings.map((b) => {
    const host = byId.get(b.hostId);
    return host ? { ...b, hostGivenName: host.given, hostAvatarUrl: host.avatar } : b;
  });
}

/* -------------------------------------------------------------- queries --- */

/** Every booking the caller may see. RLS decides what that means. */
export const getMyBookings = cache(async (): Promise<Booking[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("bookings")
    .select(SELECT)
    .order("check_in", { ascending: false });

  if (error) throw new Error(`getMyBookings: ${error.message}`);
  return withHosts((data ?? []).map(toBooking));
});

/** Trips the caller booked as a guest. */
export const getMyTrips = cache(async (): Promise<Booking[]> => {
  const supabase = await createClient();

  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub as string | undefined;
  if (!userId) return [];

  const { data, error } = await supabase
    .from("bookings")
    .select(SELECT)
    .eq("guest_id", userId)
    .order("check_in", { ascending: false });

  if (error) throw new Error(`getMyTrips: ${error.message}`);
  return withHosts((data ?? []).map(toBooking));
});

/** Reservations against the caller's own properties. */
export const getMyReservations = cache(async (): Promise<Booking[]> => {
  const supabase = await createClient();

  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub as string | undefined;
  if (!userId) return [];

  const { data, error } = await supabase
    .from("bookings")
    .select(SELECT)
    .eq("host_id", userId)
    .order("check_in", { ascending: false });

  if (error) throw new Error(`getMyReservations: ${error.message}`);
  return withHosts((data ?? []).map(toBooking));
});

/**
 * One booking by its reference.
 *
 * Returns null both when it does not exist AND when the caller may not see it,
 * because RLS filters it out before this code runs. That is deliberate: the
 * page renders 404 either way, so a reference cannot be probed to learn
 * whether it exists.
 */
export const getBookingByRef = cache(async (ref: string): Promise<Booking | null> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("bookings")
    .select(SELECT)
    .eq("booking_ref", ref)
    .maybeSingle();

  if (error && error.code !== "PGRST116") {
    throw new Error(`getBookingByRef(${ref}): ${error.message}`);
  }
  return data ? (await withHosts([toBooking(data)]))[0]! : null;
});

/**
 * One booking by its primary key.
 *
 * The reference is what people quote and what appears in URLs, so
 * getBookingByRef covers most needs — but payouts and transactions join on
 * the id, and looking those up by reference would mean a second round trip to
 * translate one into the other.
 *
 * RLS scopes it: a caller who is not the guest, the host or an admin gets
 * nothing back, so "not yours" and "does not exist" are the same answer.
 */
export const getBookingById = cache(async (id: string): Promise<Booking | null> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("bookings")
    .select(SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error && error.code !== "PGRST116") {
    throw new Error(`getBookingById(${id}): ${error.message}`);
  }
  return data ? (await withHosts([toBooking(data)]))[0]! : null;
});

/** Bookings against one property. Scoped by RLS to the host or an admin. */
export const getBookingsForProperty = cache(async (propertyId: string): Promise<Booking[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("bookings")
    .select(SELECT)
    .eq("property_id", propertyId)
    .order("check_in", { ascending: false });

  if (error) throw new Error(`getBookingsForProperty: ${error.message}`);
  return withHosts((data ?? []).map(toBooking));
});

/**
 * Split into upcoming and past, by DATE rather than by status.
 *
 * A confirmed booking whose check-out has passed is a past trip even if a cron
 * job has not yet moved it to `completed`. Sorting by status alone would show
 * last month's stay under "Upcoming" until the job caught up.
 */
export function partitionBookings(list: Booking[]) {
  const today = new Date().toISOString().slice(0, 10);

  const cancelled = list.filter(
    (b) => b.status.startsWith("cancelled") || b.status === "declined" || b.status === "expired",
  );
  const active = list.filter((b) => !cancelled.includes(b));

  return {
    upcoming: active
      .filter((b) => b.checkOut >= today)
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn)),
    past: active
      .filter((b) => b.checkOut < today)
      .sort((a, b) => b.checkIn.localeCompare(a.checkIn)),
    cancelled: cancelled.sort((a, b) => b.checkIn.localeCompare(a.checkIn)),
  };
}

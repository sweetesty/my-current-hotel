import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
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

const SELECT = `
  id, booking_ref, property_id, unit_id, instance_id, guest_id, host_id,
  status, payment_status, check_in, check_out, nights,
  adults, children, infants, rooms,
  listing_currency, price_breakdown, total_minor, host_payout_minor,
  platform_revenue_minor, cancellation_policy_snapshot,
  guest_message, special_requests, arrival_time,
  hold_expires_at, confirmed_at, checked_in_at, checked_out_at,
  cancelled_at, cancelled_by, cancellation_reason, refund_minor, created_at
`;

/* eslint-disable @typescript-eslint/no-explicit-any */

function toBooking(row: any): Booking {
  return {
    id: row.id,
    ref: row.booking_ref,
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
    breakdown: (row.price_breakdown ?? {}) as PriceBreakdown,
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

/* -------------------------------------------------------------- queries --- */

/** Every booking the caller may see. RLS decides what that means. */
export const getMyBookings = cache(async (): Promise<Booking[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("bookings")
    .select(SELECT)
    .order("check_in", { ascending: false });

  if (error) throw new Error(`getMyBookings: ${error.message}`);
  return (data ?? []).map(toBooking);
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
  return (data ?? []).map(toBooking);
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
  return (data ?? []).map(toBooking);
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
  return data ? toBooking(data) : null;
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
  return data ? toBooking(data) : null;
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
  return (data ?? []).map(toBooking);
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

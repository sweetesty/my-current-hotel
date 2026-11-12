import "server-only";

import { cache } from "react";

import { describeDbError } from "@/lib/db-error";
import { createClient } from "@/lib/supabase/server";
import type { CurrencyCode } from "@/lib/format";

/**
 * Booking change requests, for the host who has to decide them.
 *
 * `request_booking_change` and `decide_booking_change` both existed, and so
 * did the guest's side of the flow — but nothing in the host UI ever called
 * the decide function. A guest could ask to move their dates, was told "the
 * host has been notified", and the host had no screen on which to say yes or
 * no. The request sat in the table indefinitely.
 *
 * RLS scopes these rows to the two parties, so a host sees requests against
 * their own bookings and nobody else's.
 */

export type ChangeRequest = {
  id: string;
  status: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  message: string | null;
  quotedTotalMinor: number;
  deltaMinor: number;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;

  bookingRef: string;
  currentCheckIn: string;
  currentCheckOut: string;
  currentTotalMinor: number;
  currency: CurrencyCode;
  guestName: string;
  propertyTitle: string;
};

const SELECT = `
  id, status, check_in, check_out, adults, children, message,
  quoted_total_minor, delta_minor, created_at, decided_at, decision_note,
  bookings (
    booking_ref, check_in, check_out, total_minor, charge_currency,
    properties ( property_translations ( locale, title ) )
  ),
  guest:profiles!booking_change_requests_requested_by_fkey ( display_name )
`;

function titleOf(rows: { locale: string; title: string }[] | null | undefined): string {
  if (!rows?.length) return "This listing";
  return (rows.find((t) => t.locale === "en") ?? rows[0]!).title ?? "This listing";
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function toRequest(row: any): ChangeRequest {
  const booking = row.bookings ?? {};
  const property = booking.properties ?? {};

  return {
    id: row.id,
    status: row.status,
    checkIn: row.check_in,
    checkOut: row.check_out,
    adults: row.adults ?? 0,
    children: row.children ?? 0,
    message: row.message ?? null,
    quotedTotalMinor: Number(row.quoted_total_minor ?? 0),
    deltaMinor: Number(row.delta_minor ?? 0),
    createdAt: row.created_at,
    decidedAt: row.decided_at ?? null,
    decisionNote: row.decision_note ?? null,

    bookingRef: booking.booking_ref ?? "",
    currentCheckIn: booking.check_in ?? "",
    currentCheckOut: booking.check_out ?? "",
    currentTotalMinor: Number(booking.total_minor ?? 0),
    currency: (booking.charge_currency ?? "NGN") as CurrencyCode,
    guestName: row.guest?.display_name ?? "Guest",
    propertyTitle: titleOf(property.property_translations),
  };
}

/**
 * Everything the caller may see, pending first and oldest first within that.
 *
 * Oldest first because a guest waiting on an answer has travel plans they
 * cannot make — the longest wait is the most urgent, not the newest.
 */
export const getChangeRequests = cache(async (): Promise<ChangeRequest[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("booking_change_requests")
    .select(SELECT)
    .order("status", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(100);

  if (error) {
    console.error("getChangeRequests:", describeDbError(error));
    return [];
  }

  return (data ?? []).map(toRequest);
});

/** A guest's pending request on one booking, for the trip page. */
export const getPendingChangeForBooking = cache(
  async (bookingRef: string): Promise<ChangeRequest | null> => {
    const all = await getChangeRequests();
    return (
      all.find((r) => r.bookingRef === bookingRef && r.status === "pending") ?? null
    );
  },
);

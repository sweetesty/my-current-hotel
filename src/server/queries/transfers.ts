import "server-only";

import { cache } from "react";

import { describeDbError } from "@/lib/db-error";
import { createClient } from "@/lib/supabase/server";
import type { CurrencyCode } from "@/lib/format";

/**
 * Bank-transfer claims, for the admin review queue.
 *
 * RLS on booking_transfer_claims restricts rows to the claimant or an admin,
 * so an admin page gets the whole queue and a guest could only ever see their
 * own — the scoping is the database's, not a filter this module remembers.
 */

export type TransferClaim = {
  id: string;
  status: "pending" | "verified" | "rejected";
  claimedAmountMinor: number;
  currency: CurrencyCode;
  bankReference: string | null;
  senderName: string | null;
  note: string | null;
  proofPath: string;
  createdAt: string;
  reviewedAt: string | null;
  reviewNote: string | null;

  bookingRef: string;
  bookingTotalMinor: number;
  bookingStatus: string;
  paymentStatus: string;
  guestName: string;
  guestEmail: string | null;
  propertyTitle: string;
};

const SELECT = `
  id, status, claimed_amount_minor, claimed_currency, bank_reference,
  sender_name, note, proof_path, created_at, reviewed_at, review_note,
  bookings (
    booking_ref, total_minor, status, payment_status,
    properties ( property_translations ( locale, title ) )
  ),
  guest:profiles!booking_transfer_claims_guest_id_fkey ( display_name )
`;

function titleOf(rows: { locale: string; title: string }[] | null | undefined): string {
  if (!rows?.length) return "This listing";
  return (rows.find((t) => t.locale === "en") ?? rows[0]!).title ?? "This listing";
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function toClaim(row: any): TransferClaim {
  const booking = row.bookings ?? {};
  const property = booking.properties ?? {};

  return {
    id: row.id,
    status: row.status,
    claimedAmountMinor: Number(row.claimed_amount_minor ?? 0),
    currency: (row.claimed_currency ?? "NGN") as CurrencyCode,
    bankReference: row.bank_reference ?? null,
    senderName: row.sender_name ?? null,
    note: row.note ?? null,
    proofPath: row.proof_path,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at ?? null,
    reviewNote: row.review_note ?? null,

    bookingRef: booking.booking_ref ?? "",
    bookingTotalMinor: Number(booking.total_minor ?? 0),
    bookingStatus: booking.status ?? "",
    paymentStatus: booking.payment_status ?? "",
    guestName: row.guest?.display_name ?? "Guest",
    guestEmail: null,
    propertyTitle: titleOf(property.property_translations),
  };
}

/**
 * The queue, pending first.
 *
 * Oldest pending at the top: a guest waiting on a transfer has a held booking
 * and a countdown, so the longest wait is the most urgent one.
 */
export const getTransferClaims = cache(async (): Promise<TransferClaim[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("booking_transfer_claims")
    .select(SELECT)
    .order("status", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(200);

  if (error) {
    console.error("getTransferClaims:", describeDbError(error));
    return [];
  }

  return (data ?? []).map(toClaim);
});

/**
 * A short-lived link to view one receipt.
 *
 * transfer-proofs is a PRIVATE bucket: there is no public URL, and the
 * storage policy admits only admins. A signed URL is the only way to put the
 * image on a page, and it is deliberately short-lived — a receipt carries an
 * account number, and a link that works for an hour is a link that can be
 * forwarded.
 */
export async function getProofUrl(path: string): Promise<string | null> {
  const supabase = await createClient();

  const { data, error } = await supabase.storage
    .from("transfer-proofs")
    .createSignedUrl(path, 300); // five minutes

  if (error) {
    console.error("getProofUrl:", error.message);
    return null;
  }
  return data?.signedUrl ?? null;
}

/** Whether a guest has a claim awaiting review, for the trip page. */
export const getPendingClaimForBooking = cache(
  async (bookingRef: string): Promise<boolean> => {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("booking_transfer_claims")
      .select("id, bookings!inner(booking_ref)")
      .eq("bookings.booking_ref", bookingRef)
      .eq("status", "pending")
      .limit(1);

    if (error) {
      console.error("getPendingClaimForBooking:", describeDbError(error));
      return false;
    }
    return (data ?? []).length > 0;
  },
);

import "server-only";

import { describeDbError } from "@/lib/db-error";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import type { CurrencyCode } from "@/lib/format";

/**
 * Bookings that expired while a payment attempt was outstanding.
 *
 * Each row is potentially somebody who has been charged for a stay that no
 * longer exists — the race 0059 now prevents, found when a guest paid at
 * Paystack, the webhook could not reach us, and the hold sweeper released the
 * dates a few minutes later.
 *
 * It should be empty. It is worth being able to ask anyway: a list that is
 * normally empty is the cheapest possible monitor, and the alternative is
 * nobody noticing until a guest complains.
 */

export type RefundOwed = {
  bookingRef: string;
  totalMinor: number;
  currency: CurrencyCode;
  status: string;
  paymentStatus: string;
  provider: string;
  providerReference: string;
  paymentAttemptStatus: string;
  paymentAttemptedAt: string;
  bookedAt: string;
  guestName: string;
  guestEmail: string | null;
};

/**
 * Read with the SERVICE ROLE, behind an admin check.
 *
 * The view is granted to service_role alone: it joins bookings to payments
 * across every account, so it is not something an ordinary session may read
 * however carefully the page is written. The admin check runs first on the
 * CALLER's own client, asking Postgres rather than trusting a role this
 * process decoded itself.
 *
 * Returning an empty list for a non-admin rather than throwing: the page
 * above is already behind requireAdmin, so reaching here without the role
 * means something is wrong with the layout, not with the caller — and a blank
 * screen is a better failure than a stack trace containing other people's
 * bookings.
 */
export async function getRefundsOwed(): Promise<RefundOwed[]> {
  const supabase = await createClient();

  const { data: isAdmin } = await supabase.rpc("is_admin_caller");
  if (!isAdmin) {
    console.warn("getRefundsOwed: called without an admin role");
    return [];
  }

  const service = createServiceClient();

  const { data, error } = await service
    .from("expired_with_payment_attempts")
    .select("*")
    .limit(100);

  if (error) {
    console.error("getRefundsOwed:", describeDbError(error));
    return [];
  }

  /**
   * Guest names come from a second read, not a join in the view.
   *
   * The view is deliberately about bookings and payments; widening it to
   * carry profile columns would make a finance view depend on the shape of
   * the profile table. One extra query for a list that is normally empty is
   * a fair trade.
   */
  const guestIds = [...new Set((data ?? []).map((r) => r.guest_id as string).filter(Boolean))];

  const names = new Map<string, string>();
  if (guestIds.length > 0) {
    const { data: profiles } = await service
      .from("profiles")
      .select("id, display_name")
      .in("id", guestIds);

    for (const p of profiles ?? []) {
      names.set(p.id as string, (p.display_name as string) ?? "Guest");
    }
  }

  return (data ?? []).map((row) => ({
    bookingRef: row.booking_ref as string,
    totalMinor: Number(row.total_minor ?? 0),
    currency: (row.charge_currency ?? "NGN") as CurrencyCode,
    status: row.status as string,
    paymentStatus: row.payment_status as string,
    provider: (row.provider as string) ?? "",
    providerReference: (row.provider_reference as string) ?? "",
    paymentAttemptStatus: (row.payment_attempt_status as string) ?? "",
    paymentAttemptedAt: row.payment_attempted_at as string,
    bookedAt: row.booked_at as string,
    guestName: names.get(row.guest_id as string) ?? "Guest",
    guestEmail: null,
  }));
}

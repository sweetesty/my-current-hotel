"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { describeDbError } from "@/lib/db-error";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { createRefund, verifyTransaction } from "@/server/payments/paystack";

/**
 * Refunding a guest.
 *
 * Built for the case 0059 describes: a payment that succeeded against a
 * booking whose hold had already expired. The room went back on sale, so the
 * booking cannot be honoured and the money has to go back.
 *
 * THE ORDER MATTERS, and it is: verify → refund at the provider → record.
 *
 *   * VERIFY first, because refunding something that was never paid would
 *     send money to somebody who never sent any.
 *   * PROVIDER before ledger, because our books should never claim a refund
 *     the bank has not made. The opposite order risks a ledger that says a
 *     guest was refunded when the call failed — and nobody chasing it,
 *     because our records look settled.
 *
 * If the provider succeeds and the ledger write then fails, the money HAS
 * gone back and our books are behind. That is the safe direction to fail in,
 * and it is logged loudly for reconciliation rather than retried blindly.
 */

const Input = z.object({
  bookingRef: z.string().regex(/^MCH-[A-Z0-9]{3}-[A-Z0-9]{4}$/),
  /** Minor units. Omitted refunds everything outstanding. */
  amountMinor: z.coerce.number().int().positive().optional(),
  reason: z.string().trim().max(300).optional(),
});

export type RefundResult =
  | { ok: true; refundedMinor: number; message: string }
  | { ok: false; error: string };

export async function refundBookingAction(
  input: z.input<typeof Input>,
): Promise<RefundResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to issue a refund." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the refund details." };

  /**
   * Admin only, checked against the DATABASE rather than a session claim.
   *
   * `app.is_admin()` reads the verified JWT inside Postgres. Reading a role
   * from the session object here would trust a value this process shaped
   * itself; this asks the database, which is the same thing every RLS policy
   * asks.
   */
  const supabase = await createClient();
  const { data: isAdmin, error: roleError } = await supabase.rpc("is_admin_caller");

  if (roleError || !isAdmin) {
    return { ok: false, error: "You do not have permission to issue refunds." };
  }

  const service = createServiceClient();

  const { data: booking, error: bookingError } = await service
    .from("bookings")
    .select("id, booking_ref, total_minor, refund_minor, charge_currency, payment_status, status")
    .eq("booking_ref", parsed.data.bookingRef)
    .maybeSingle();

  if (bookingError || !booking) {
    console.error("refundBookingAction booking:", bookingError && describeDbError(bookingError));
    return { ok: false, error: "We couldn't find that booking." };
  }

  const { data: payment } = await service
    .from("payments")
    .select("id, provider, provider_reference, status, amount_minor")
    .eq("booking_id", booking.id)
    .in("status", ["succeeded", "partially_refunded", "requires_payment", "processing"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!payment?.provider_reference) {
    return { ok: false, error: "There is no payment on this booking to refund." };
  }

  /* -------------------------------------------------- 1. verify --------- */
  let tx;
  try {
    tx = await verifyTransaction(payment.provider_reference as string);
  } catch (err) {
    console.error("refundBookingAction verify:", err);
    return { ok: false, error: "We couldn't reach Paystack to check that payment." };
  }

  if (tx.status !== "success") {
    return {
      ok: false,
      error: `Paystack reports this payment as ${tx.status}. Nothing was taken, so there is nothing to refund.`,
    };
  }

  const alreadyRefunded = Number(booking.refund_minor ?? 0);
  const outstanding = tx.amountMinor - alreadyRefunded;
  const amount = parsed.data.amountMinor ?? outstanding;

  if (amount <= 0) return { ok: false, error: "This payment has already been fully refunded." };
  if (amount > outstanding) {
    return {
      ok: false,
      error: `That is more than the ${outstanding} outstanding on this payment.`,
    };
  }

  /* -------------------------------------------- 2. refund at Paystack --- */
  try {
    await createRefund({
      reference: payment.provider_reference as string,
      // Paystack treats an omitted amount as "everything"; passing it
      // explicitly keeps a partial refund honest.
      amountMinor: amount,
      reason: parsed.data.reason ?? `Refund for ${booking.booking_ref}`,
      /**
       * Idempotency key derived from the booking and amount.
       *
       * A double-click must not send the money twice. Paystack dedupes on
       * this, so the second call returns the first refund rather than
       * creating another.
       */
      idempotencyKey: `refund-${booking.booking_ref}-${amount}`,
    });
  } catch (err) {
    console.error("refundBookingAction paystack refund:", err);
    return {
      ok: false,
      error: "Paystack refused the refund. Nothing has been recorded — check the dashboard.",
    };
  }

  /* --------------------------------------------------- 3. record -------- */
  const { data: total, error: ledgerError } = await service.rpc("refund_booking_payment", {
    p_payment_id: payment.id as string,
    p_amount_minor: amount,
    p_reason: parsed.data.reason ?? "Booking could not be honoured",
    p_provider_reference: payment.provider_reference as string,
  });

  if (ledgerError) {
    /**
     * The money HAS gone back; only our books are behind.
     *
     * Deliberately not retried in a loop and not reported as a failure to
     * refund — telling an admin "the refund failed" when it did not is how a
     * guest gets paid twice.
     */
    console.error(
      `REFUND RECORDED AT PAYSTACK BUT NOT IN THE LEDGER — ${booking.booking_ref}, ` +
        `${amount} ${booking.charge_currency}, reference ${payment.provider_reference}: ` +
        describeDbError(ledgerError),
    );
    return {
      ok: false,
      error:
        "The refund was sent, but we could not record it. Do NOT refund again — reconcile this booking by hand.",
    };
  }

  revalidatePath("/admin/finance/refunds");
  revalidatePath(`/trips/${booking.booking_ref}`);

  return {
    ok: true,
    refundedMinor: Number(total ?? amount),
    message: `Refunded. The guest will see it back on their card within a few working days.`,
  };
}

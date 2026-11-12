"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { describeDbError } from "@/lib/db-error";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { dispatchNotificationsNow } from "@/server/notifications/dispatch-now";
import { verifyTransaction } from "@/server/payments/paystack";
import { settlePayment } from "@/server/payments/settle";

/**
 * Ask Paystack directly whether a payment went through.
 *
 * The webhook is still the primary path and nothing here replaces it. This is
 * reconciliation, for the two cases where waiting is not good enough:
 *
 *   * LOCAL DEVELOPMENT — Paystack delivers webhooks to a public URL and
 *     cannot reach localhost, so `charge.success` never arrives and a booking
 *     stays on "Holding" forever however long you wait. That is the
 *     correct refusal (we never confirm on a browser's say-so) and it makes
 *     the flow untestable without a tunnel.
 *
 *   * PRODUCTION — webhooks are delayed or lost occasionally. A guest who has
 *     paid should not be left on a spinner because a delivery failed.
 *
 * THIS IS NOT TRUSTING THE CLIENT. The browser supplies nothing but a booking
 * reference it already owns; the amount, currency and status all come from
 * OUR call to Paystack's API with OUR secret key. The booking's own total is
 * what the amount is checked against — a tampered URL cannot describe a
 * payment that Paystack does not confirm.
 */

const Input = z.object({
  bookingRef: z.string().regex(/^MCH-[A-Z0-9]{3}-[A-Z0-9]{4}$/),
});

export type VerifyPaymentResult =
  | { ok: true; settled: boolean; message: string }
  | { ok: false; error: string };

export async function verifyPaymentAction(
  input: z.input<typeof Input>,
): Promise<VerifyPaymentResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to check your payment." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That booking reference is not valid." };

  const supabase = await createClient();

  /**
   * RLS scopes this to the caller's own bookings.
   *
   * So a reference belonging to somebody else simply returns nothing, and
   * this cannot be used to probe other people's payments.
   */
  const { data: booking, error: bookingError } = await supabase
    .from("bookings")
    .select("id, booking_ref, total_minor, charge_currency, payment_status, status")
    .eq("booking_ref", parsed.data.bookingRef)
    .maybeSingle();

  if (bookingError) {
    console.error("verifyPaymentAction booking:", describeDbError(bookingError));
    return { ok: false, error: "We couldn't check that booking." };
  }
  if (!booking) return { ok: false, error: "We couldn't find that booking." };

  if (booking.payment_status === "succeeded") {
    return { ok: true, settled: true, message: "This booking is already paid." };
  }

  /** The payment row created when the guest was sent to Paystack. */
  const { data: payment } = await supabase
    .from("payments")
    .select("id, provider_reference, status, amount_minor")
    .eq("booking_id", booking.id)
    .eq("provider", "paystack")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!payment?.provider_reference) {
    return { ok: false, error: "No card payment has been started for this booking." };
  }

  /* ------------------------------------------------- ask Paystack ------- */
  let tx;
  try {
    tx = await verifyTransaction(payment.provider_reference as string);
  } catch (err) {
    console.error("verifyPaymentAction paystack:", err);
    return { ok: false, error: "We couldn't reach the payment provider. Try again shortly." };
  }

  if (tx.status !== "success") {
    return {
      ok: true,
      settled: false,
      message:
        tx.status === "abandoned"
          ? "That payment was not completed. You can try again."
          : `Paystack reports this payment as ${tx.status}.`,
    };
  }

  /**
   * The amount must match THIS PAYMENT, not the booking total.
   *
   * It used to compare against `booking.total_minor`, on the reasoning that
   * the total is the figure the guest was quoted. That stopped being true the
   * moment a booking could be part-paid: after a date change, the guest pays
   * the ₦244,200 difference, Paystack reports ₦244,200, the booking total is
   * ₦1,720,800, and the check rejected a perfectly good payment with "the
   * amount paid does not match this booking" — money taken, booking not
   * settled.
   *
   * Comparing against the payment row is still a server-side figure: the row
   * was written by /api/payments/initialize from booking_balance_due, not
   * from anything the browser sent. The guard that matters is unchanged —
   * what Paystack says it collected must equal what we asked it to collect.
   */
  if (tx.amountMinor !== Number(payment.amount_minor)) {
    console.error(
      `verifyPaymentAction: amount mismatch on ${booking.booking_ref} — ` +
        `paystack ${tx.amountMinor}, payment row ${payment.amount_minor}, ` +
        `booking total ${booking.total_minor}`,
    );
    return {
      ok: false,
      error: "The amount paid does not match this booking. Contact support with your reference.",
    };
  }

  if (tx.currency !== booking.charge_currency) {
    return {
      ok: false,
      error: "The currency paid does not match this booking. Contact support with your reference.",
    };
  }

  /**
   * Paid, but the booking is gone.
   *
   * The hold lapsed before the payment could be confirmed and the sweeper
   * released the dates — the race 0059 now prevents, but one that can still
   * happen to a booking expired before that fix, or if a provider confirms
   * long after the fact.
   *
   * Settling anyway would be wrong: the room has been back on sale and may
   * well be booked by somebody else, so confirming would promise a bed that
   * is not there. The honest outcome is a refund, and the guest should be
   * TOLD that rather than asked to go and explain it to support. They did
   * nothing wrong and they are owed their money back.
   *
   * Logged loudly because a human has to action the refund — a guest should
   * never have to notice this themselves.
   */
  const bookingGone =
    booking.status === "expired" ||
    String(booking.status).startsWith("cancelled") ||
    booking.status === "declined";

  if (bookingGone) {
    console.error(
      `REFUND NEEDED: ${booking.booking_ref} is ${booking.status} but Paystack reports ` +
        `${tx.reference} as success for ${tx.amountMinor} ${tx.currency}.`,
    );
    return {
      ok: true,
      settled: false,
      message:
        "Your payment went through, but this booking's hold had already expired — so we are refunding you in full. Nothing further is needed from you, and the money will be back on your card within a few working days.",
    };
  }

  /* ------------------------------------------------------- settle ------- */
  /**
   * Settlement runs as the SERVICE ROLE, not as the guest.
   *
   *     42501  permission denied for function settle_booking_payment
   *
   * That function is granted to service_role alone, deliberately: confirming
   * a booking and posting to the ledger is not something a guest's own
   * session may ever do, however it is reached. Calling it with the user's
   * client was refused — correctly — and the booking sat on "Holding" with
   * the money already taken.
   *
   * Escalating here is legitimate because the AUTHORITY IS NOT THE USER. The
   * ownership check above ran on the guest's own RLS-scoped client, and the
   * payment itself was confirmed by our own call to Paystack with our secret
   * key. The browser contributed a booking reference it already owned and
   * nothing else.
   *
   * This is the narrow exception the note on createServiceClient describes —
   * a privileged operation behind an independent verification — not a way
   * around a policy that is merely inconvenient.
   */
  const service = createServiceClient();

  /**
   * Idempotent on an already-settled payment, so a webhook arriving a moment
   * later cannot double-post the ledger — whichever gets there first wins and
   * the other is a no-op.
   */
  const settled = await settlePayment(service, payment.id as string, {
    channel: tx.channel,
    paidAt: tx.paidAt,
    feesMinor: tx.feesMinor,
    authorizationCode: tx.authorizationCode,
    cardBrand: tx.cardBrand,
    cardLast4: tx.cardLast4,
    cardBank: tx.cardBank,
    cardCountry: tx.cardCountry,
  });

  if (!settled.ok) {
    console.error("verifyPaymentAction settle:", settled.error);
    return {
      ok: false,
      error:
        "Your payment went through but we could not confirm the booking. Contact support with your reference — you have not been charged twice.",
    };
  }


  /**
   * Send the queued messages now rather than on the next sweep.
   *
   * The trigger has already written the notification rows; this kicks the
   * dispatcher so a confirmation arrives while the guest is still looking at
   * the screen. Fire-and-forget — see dispatch-now.
   */
  await dispatchNotificationsNow();

  revalidatePath(`/trips/${booking.booking_ref}`);
  revalidatePath(`/bookings/${booking.booking_ref}/processing`);

  return { ok: true, settled: true, message: "Payment confirmed." };
}

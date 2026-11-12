"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient, createServiceClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";
import { dispatchNotificationsNow } from "@/server/notifications/dispatch-now";
import { settlePayment } from "@/server/payments/settle";
import { verifyTransaction } from "@/server/payments/paystack";

/**
 * Settle a payment the provider confirms but our side never recorded.
 *
 * The recovery action for a stranded charge. It re-verifies against Paystack
 * first — this never trusts the admin's reading of a screen, any more than
 * the ordinary path trusts the browser — and then runs the SAME settlement
 * functions as the webhook. There is no special "admin settlement"; a booking
 * rescued here is indistinguishable from one that worked first time, because
 * a second code path for fixing money is a second code path to get wrong.
 *
 * What this deliberately cannot do: settle a payment Paystack does not
 * confirm, or settle one for a different amount than was collected. An admin
 * who believes a payment landed is not evidence that it did.
 */

const Input = z.object({
  paymentId: z.string().uuid(),
});

export type ReconcileResult =
  | { ok: true; message: string }
  | { ok: false; error: string };

export async function reconcilePaymentAction(
  input: z.input<typeof Input>,
): Promise<ReconcileResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That payment reference is not valid." };

  /**
   * The admin check runs in the DATABASE, on the caller's own client.
   *
   * Asking Postgres who this is, rather than trusting a role this process
   * decoded for itself — the same rule as every other privileged action here.
   */
  const supabase = await createClient();
  const { data: isAdmin, error: adminError } = await supabase.rpc("is_admin_caller");

  if (adminError) {
    console.error("reconcilePaymentAction admin check:", describeDbError(adminError));
    return { ok: false, error: "We couldn't verify your permissions." };
  }
  if (!isAdmin) return { ok: false, error: "This is an admin action." };

  const service = createServiceClient();

  const { data: payment, error } = await service
    .from("payments")
    .select("id, provider_reference, status, amount_minor, currency, bookings ( booking_ref )")
    .eq("id", parsed.data.paymentId)
    .single();

  if (error || !payment) {
    return { ok: false, error: "We couldn't find that payment." };
  }

  if (payment.status === "succeeded") {
    return { ok: true, message: "That payment was already settled." };
  }

  /* --------------------------------------------- ask the provider ------- */
  let tx;
  try {
    tx = await verifyTransaction(payment.provider_reference as string);
  } catch (err) {
    console.error("reconcilePaymentAction paystack:", err);
    return { ok: false, error: "We couldn't reach Paystack. Try again shortly." };
  }

  if (tx.status !== "success") {
    return {
      ok: false,
      error: `Paystack reports this payment as "${tx.status}". Nothing to settle.`,
    };
  }

  /**
   * The amount guard, kept — against the PAYMENT row.
   *
   * This is the check that wrongly compared against the booking total and
   * stranded a balance payment. Its intent was always right: what the
   * provider collected must equal what we asked it to collect. Only the
   * reference point was wrong.
   */
  if (tx.amountMinor !== Number(payment.amount_minor) || tx.currency !== payment.currency) {
    return {
      ok: false,
      error:
        `Paystack collected ${tx.amountMinor} ${tx.currency} but this payment is for ` +
        `${payment.amount_minor} ${payment.currency}. This needs investigating, not settling.`,
    };
  }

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
    console.error("reconcilePaymentAction settle:", settled.error);
    return { ok: false, error: `Settlement failed: ${settled.error}` };
  }

  await dispatchNotificationsNow();

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const bookingRef = (payment as any).bookings?.booking_ref as string | undefined;

  revalidatePath("/admin/finance/reconcile");
  if (bookingRef) revalidatePath(`/trips/${bookingRef}`);

  return {
    ok: true,
    message:
      settled.kind === "balance"
        ? "Balance settled. The guest has been notified."
        : "Payment settled and the booking confirmed. The guest has been notified.",
  };
}

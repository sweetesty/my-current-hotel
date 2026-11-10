import { NextResponse, type NextRequest } from "next/server";

import type { Json } from "@/lib/supabase/types";
import { createServiceClient } from "@/lib/supabase/server";
import {
  verifyWebhookSignature,
  verifyTransaction,
  type PaystackWebhookEvent,
} from "@/server/payments/paystack";

/**
 * Paystack webhook receiver.
 *
 * THIS is where a booking becomes paid. Not the browser, not the callback page,
 * not a client-side success handler — here, after a signature check.
 *
 * Node runtime, because signature verification needs node:crypto.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  /**
   * Read the RAW body. Parsing to JSON and re-stringifying would reorder keys
   * and normalise whitespace, and the HMAC would never match.
   */
  const rawBody = await request.text();
  const signature = request.headers.get("x-paystack-signature");

  if (!verifyWebhookSignature(rawBody, signature)) {
    // Do not echo anything useful. An attacker probing this endpoint learns
    // only that it exists.
    console.warn("[paystack] rejected webhook with an invalid signature");
    return new NextResponse("Invalid signature", { status: 401 });
  }

  let event: PaystackWebhookEvent;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new NextResponse("Malformed payload", { status: 400 });
  }

  const db = createServiceClient();

  /**
   * Event id for deduplication. Paystack retries aggressively on any non-2xx,
   * and will happily deliver the same event several times even on success.
   * Processing `charge.success` twice would double-credit the ledger.
   */
  const eventId =
    (event.data?.id as string | number | undefined)?.toString() ??
    `${event.event}:${event.data?.reference}`;

  // Claim the event. The primary key on webhook_events makes this atomic: if a
  // concurrent delivery already inserted it, this fails and we stop.
  const { error: claimError } = await db.from("webhook_events").insert({
    id: eventId,
    provider: "paystack",
    event_type: event.event,
    payload: event as unknown as Json,
    signature_ok: true,
  });

  if (claimError) {
    if (claimError.code === "23505") {
      // Already seen. 200 so Paystack stops retrying.
      return NextResponse.json({ received: true, duplicate: true });
    }
    console.error("[paystack] could not record event", claimError);
    // 500 so it IS retried — we would rather reprocess than lose an event.
    return new NextResponse("Storage error", { status: 500 });
  }

  try {
    await handleEvent(event, db);

    await db
      .from("webhook_events")
      .update({ processed_at: new Date().toISOString() })
      .eq("id", eventId);

    return NextResponse.json({ received: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    console.error(`[paystack] failed handling ${event.event}:`, message);

    await db
      .from("webhook_events")
      .update({ last_error: message, attempts: 1 })
      .eq("id", eventId);

    // Non-2xx asks Paystack to retry with backoff.
    return new NextResponse("Processing failed", { status: 500 });
  }
}

type ServiceDb = ReturnType<typeof createServiceClient>;

async function handleEvent(event: PaystackWebhookEvent, db: ServiceDb) {
  switch (event.event) {
    case "charge.success":
      return handleChargeSuccess(event, db);
    case "charge.failed":
      return handleChargeFailed(event, db);
    case "refund.processed":
      return handleRefundProcessed(event, db);
    case "transfer.success":
      return handleTransfer(event, db, "paid");
    case "transfer.failed":
      return handleTransfer(event, db, "failed");
    case "transfer.reversed":
      return handleTransfer(event, db, "reversed");
    default:
      // Recorded above, deliberately ignored.
      return;
  }
}

/* ------------------------------------------------------------ charges */

async function handleChargeSuccess(event: PaystackWebhookEvent, db: ServiceDb) {
  const reference = event.data?.reference as string;
  if (!reference) throw new Error("charge.success without a reference");

  /**
   * Re-verify against the API rather than trusting the webhook body.
   *
   * The signature proves the message came from Paystack, but an out-of-order or
   * replayed delivery can still carry stale state. The verify endpoint is the
   * current truth.
   */
  const verified = await verifyTransaction(reference);

  if (verified.status !== "success") {
    console.warn(`[paystack] ${reference} webhook said success, API says ${verified.status}`);
    return;
  }

  const { data: payment, error } = await db
    .from("payments")
    .select("id, booking_id, amount_minor, currency, status")
    .eq("provider_reference", reference)
    .single();

  if (error || !payment) throw new Error(`No payment row for reference ${reference}`);

  // Already settled by the callback path. Nothing to do.
  if (payment.status === "succeeded") return;

  /**
   * Amount check. If the charged amount does not match what we quoted, do NOT
   * confirm the booking — flag it for a human. This catches tampering and our
   * own currency bugs, which are far more likely.
   */
  if (verified.amountMinor !== payment.amount_minor || verified.currency !== payment.currency) {
    await db
      .from("payments")
      .update({
        status: "disputed",
        failure_message: `Amount mismatch: expected ${payment.amount_minor} ${payment.currency}, received ${verified.amountMinor} ${verified.currency}`,
      })
      .eq("id", payment.id);

    throw new Error(`Amount mismatch on ${reference} — booking not confirmed`);
  }

  // settle_booking_payment() is a SECURITY DEFINER RPC that, in one
  // transaction: marks the payment succeeded, moves the booking to confirmed,
  // writes the balanced ledger pair, and queues the notification outbox rows.
  const { error: settleError } = await db.rpc("settle_booking_payment", {
    p_payment_id: payment.id,
    p_channel: verified.channel ?? undefined,
    p_paid_at: verified.paidAt ?? undefined,
    p_provider_fee_minor: verified.feesMinor ?? undefined,
    p_authorization_code: verified.authorizationCode ?? undefined,
    p_card_brand: verified.cardBrand ?? undefined,
    p_card_last4: verified.cardLast4 ?? undefined,
    p_card_bank: verified.cardBank ?? undefined,
    p_card_country: verified.cardCountry ?? undefined,
  });

  if (settleError) throw new Error(`settle_booking_payment: ${settleError.message}`);
}

async function handleChargeFailed(event: PaystackWebhookEvent, db: ServiceDb) {
  const reference = event.data?.reference as string;
  if (!reference) return;

  await db
    .from("payments")
    .update({
      status: "failed",
      failure_message: (event.data?.gateway_response as string) ?? "Payment failed",
    })
    .eq("provider_reference", reference);

  /**
   * The booking is left on its hold to expire naturally rather than cancelled
   * outright. A declined card is very often retried successfully within a
   * minute, and tearing the reservation down immediately loses that sale.
   */
}

/* ------------------------------------------------------------ refunds */

async function handleRefundProcessed(event: PaystackWebhookEvent, db: ServiceDb) {
  const reference = (event.data?.transaction_reference ?? event.data?.reference) as string;
  if (!reference) return;

  const { data: payment } = await db
    .from("payments")
    .select("id, amount_minor")
    .eq("provider_reference", reference)
    .single();

  if (!payment) return;

  const refunded = Number(event.data?.amount ?? 0);

  await db
    .from("refunds")
    .update({ status: "succeeded", completed_at: new Date().toISOString() })
    .eq("payment_id", payment.id)
    .eq("status", "processing");

  await db
    .from("payments")
    .update({
      status: refunded >= payment.amount_minor ? "refunded" : "partially_refunded",
    })
    .eq("id", payment.id);
}

/* ------------------------------------------------------------ payouts */

async function handleTransfer(
  event: PaystackWebhookEvent,
  db: ServiceDb,
  status: "paid" | "failed" | "reversed",
) {
  const reference = event.data?.reference as string;
  if (!reference) return;

  await db
    .from("payouts")
    .update({
      status,
      ...(status === "paid" ? { paid_at: new Date().toISOString() } : {}),
      ...(status !== "paid"
        ? { failure_message: (event.data?.reason as string) ?? `Transfer ${status}` }
        : {}),
    })
    .eq("reference", reference);
}

/** Paystack only POSTs. Anything else gets a flat 405. */
export async function GET() {
  return new NextResponse("Method not allowed", { status: 405 });
}

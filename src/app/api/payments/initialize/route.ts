import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { clientIp, rateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import {
  initializeTransaction,
  isSupportedCurrency,
  paymentReference,
} from "@/server/payments/paystack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Starts a payment for an existing booking hold.
 *
 * The client sends a booking reference and NOTHING ELSE that touches money.
 * The amount is read from the booking row, which was written from a
 * server-computed quote. If the browser could name its own price, no amount of
 * webhook verification downstream would save us.
 */
const BodySchema = z
  .object({
    bookingRef: z.string().regex(/^MCH-[A-Z0-9]{3}-[A-Z0-9]{4}$/, "Invalid booking reference"),
    // Advisory only — Paystack decides what it will actually show.
    channel: z.enum(["card", "bank_transfer", "ussd", "mobile_money"]).optional(),
  })
  .strict(); // reject unknown keys outright rather than silently dropping them

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return problem(401, "AUTH_REQUIRED", "Sign in to complete this booking.");
  }
  if (session.accountStatus !== "active") {
    return problem(403, "ACCOUNT_NOT_ACTIVE", "This account cannot make bookings.");
  }

  // Keyed by user, not IP: a shared office NAT must not lock everyone out, and
  // the session is already authenticated so the key cannot be spoofed.
  const limit = await rateLimit("payment:initialize", session.userId);
  if (!limit.success) {
    return NextResponse.json(
      {
        error: {
          code: "TOO_MANY_REQUESTS",
          message: "Too many payment attempts. Wait a moment and try again.",
        },
      },
      { status: 429, headers: rateLimitHeaders(limit) },
    );
  }
  void clientIp(request.headers); // reserved for abuse analytics

  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await request.json());
  } catch (err) {
    const issue = err instanceof z.ZodError ? err.issues[0]?.message : undefined;
    return problem(400, "INVALID_REQUEST", issue ?? "Malformed request.");
  }

  // User-scoped client: RLS guarantees this only resolves a booking the caller
  // is actually a party to. No ownership check in application code is needed,
  // and none would be trustworthy on its own.
  const supabase = await createClient();

  const { data: booking, error } = await supabase
    .from("bookings")
    .select(
      "id, booking_ref, guest_id, status, payment_status, total_minor, charge_currency, hold_expires_at, property_id",
    )
    .eq("booking_ref", body.bookingRef)
    .single();

  if (error || !booking) {
    // 404 rather than 403: a 403 would confirm the reference exists.
    return problem(404, "BOOKING_NOT_FOUND", "We couldn't find that booking.");
  }

  if (booking.guest_id !== session.userId) {
    return problem(404, "BOOKING_NOT_FOUND", "We couldn't find that booking.");
  }

  if (booking.payment_status === "succeeded") {
    return problem(409, "ALREADY_PAID", "This booking has already been paid for.");
  }

  if (!["hold", "pending_payment", "pending_host"].includes(booking.status)) {
    return problem(409, "BOOKING_NOT_PAYABLE", "This booking is no longer awaiting payment.");
  }

  if (booking.hold_expires_at && new Date(booking.hold_expires_at) < new Date()) {
    return problem(
      409,
      "HOLD_EXPIRED",
      "Your hold expired and the dates were released. Check availability again for a fresh quote.",
    );
  }

  if (!isSupportedCurrency(booking.charge_currency)) {
    return problem(
      422,
      "CURRENCY_UNSUPPORTED",
      `We can't currently charge in ${booking.charge_currency}.`,
    );
  }

  /**
   * Service role from here: payment rows are not writable from a user session
   * by design (see 0007 — no INSERT grant on `payments` for `authenticated`).
   */
  const admin = createServiceClient();

  // Count prior attempts so a retried card gets a fresh, unique reference.
  const { count } = await admin
    .from("payments")
    .select("id", { count: "exact", head: true })
    .eq("booking_id", booking.id);

  const attempt = (count ?? 0) + 1;
  const reference = paymentReference(booking.booking_ref, attempt);

  const { data: payment, error: paymentError } = await admin
    .from("payments")
    .insert({
      booking_id: booking.id,
      provider: "paystack",
      provider_reference: reference,
      status: "requires_payment",
      amount_minor: booking.total_minor,
      currency: booking.charge_currency,
    })
    .select("id")
    .single();

  if (paymentError || !payment) {
    console.error("[payments] could not create payment row", paymentError);
    return problem(500, "PAYMENT_INIT_FAILED", "We couldn't start the payment. Please try again.");
  }

  try {
    const result = await initializeTransaction({
      reference,
      email: session.email,
      amountMinor: booking.total_minor,
      currency: booking.charge_currency,
      callbackUrl: `${process.env.NEXT_PUBLIC_SITE_URL}/bookings/${booking.booking_ref}/processing`,
      channels: body.channel ? [body.channel] : undefined,
      metadata: {
        booking_ref: booking.booking_ref,
        booking_id: booking.id,
        guest_id: session.userId,
        property_id: booking.property_id,
      },
    });

    return NextResponse.json({
      authorizationUrl: result.authorizationUrl,
      reference: result.reference,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown payment error";
    console.error("[payments] Paystack initialize failed", message);

    await admin
      .from("payments")
      .update({ status: "failed", failure_message: message })
      .eq("id", payment.id);

    return problem(
      502,
      "PROVIDER_UNAVAILABLE",
      "Our payment provider didn't respond. Nothing has been charged — please try again.",
    );
  }
}

/**
 * Error shape shared by every API route: a stable machine `code` for the
 * client to branch on, and a `message` safe to show a user as-is.
 */
function problem(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * The booking path: quote → hold → payment.
 *
 * These exist because the checkout had no server path at all. The database
 * carried a correct booking engine — create_quote, create_booking_hold, the
 * GiST exclusion constraint — and the UI simulated success with a setTimeout
 * and a hardcoded reference. Nothing was ever written.
 *
 * WHY SERVER ACTIONS rather than route handlers: these are form submissions
 * from a React component, and actions give CSRF protection and typed
 * arguments without hand-writing fetch plumbing. The Paystack call stays a
 * route handler because it already exists and is also hit from elsewhere.
 *
 * WHAT IS NOT TRUSTED FROM THE CLIENT:
 *   - prices. createQuote takes a unit and dates; the DATABASE computes the
 *     money. Migration 0009 removed the client's ability to insert a quote
 *     precisely so a forged ₦0.01 booking is impossible.
 *   - the guest id. Taken from the session, never a parameter.
 *   - availability. Enforced by the exclusion constraint, not by a check here.
 */

/* ------------------------------------------------------------------ quote */

const QuoteInput = z.object({
  unitId: z.string().uuid("Choose a room type"),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid check-in date"),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid check-out date"),
  adults: z.number().int().min(1).max(16),
  children: z.number().int().min(0).max(10).default(0),
  infants: z.number().int().min(0).max(5).default(0),
  rooms: z.number().int().min(1).max(8).default(1),
});

export type QuoteResult =
  | { ok: true; quoteId: string; totalMinor: number; currency: string; expiresAt: string }
  | { ok: false; error: string };

export async function createQuoteAction(input: z.infer<typeof QuoteInput>): Promise<QuoteResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue with this booking." };

  const parsed = QuoteInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Those dates are not valid." };
  }
  if (parsed.data.checkOut <= parsed.data.checkIn) {
    return { ok: false, error: "Check-out has to be after check-in." };
  }

  const limit = await rateLimit("booking:quote", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many attempts. Wait a moment and try again." };
  }

  const supabase = await createClient();

  // smallint columns: the RPC's parameter types must match or Postgres cannot
  // resolve the overload.
  const { data, error } = await supabase
    .rpc("create_quote", {
      p_unit_id: parsed.data.unitId,
      p_check_in: parsed.data.checkIn,
      p_check_out: parsed.data.checkOut,
      p_adults: parsed.data.adults,
      p_children: parsed.data.children,
      p_infants: parsed.data.infants,
      p_rooms: parsed.data.rooms,
    })
    .single();

  if (error || !data) {
    console.error("createQuoteAction:", error?.message);
    return { ok: false, error: translate(error?.message) };
  }

  const quote = data as {
    id: string;
    total_minor: number;
    currency: string;
    expires_at: string;
  };

  return {
    ok: true,
    quoteId: quote.id,
    totalMinor: quote.total_minor,
    currency: quote.currency,
    expiresAt: quote.expires_at,
  };
}

/* ------------------------------------------------------------------- hold */

const HoldInput = z.object({
  quoteId: z.string().uuid(),
  guestMessage: z.string().trim().max(1000).optional(),
  specialRequests: z.string().trim().max(1000).optional(),
  /**
   * The contact number the guest typed at checkout.
   *
   * The form asks for this under "Only shared with a host 48 hours before
   * check-in", and it was being thrown away — the action never forwarded it,
   * so the host's reservation card read "No phone on file" for a guest who
   * had just supplied one. Stored on the profile, which is where the rest of
   * the app reads a contact number from.
   */
  guestPhone: z.string().trim().max(32).optional(),
});

export type HoldResult =
  | { ok: true; bookingRef: string; holdExpiresAt: string | null }
  | { ok: false; error: string };

export async function createHoldAction(input: z.infer<typeof HoldInput>): Promise<HoldResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue with this booking." };

  const parsed = HoldInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That quote is no longer valid." };

  const limit = await rateLimit("booking:hold", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many booking attempts. Wait a moment and try again." };
  }

  const supabase = await createClient();

  /**
   * The idempotency key is derived from the QUOTE, not generated fresh.
   *
   * A double-submitted form, a retried request or an impatient second click
   * must not produce two holds on the same quote. Deriving it means the second
   * attempt presents the same key and the database recognises it.
   */
  const { data, error } = await supabase
    .rpc("create_booking_hold", {
      p_quote_id: parsed.data.quoteId,
      p_idempotency_key: `hold:${parsed.data.quoteId}`,
      p_guest_message: parsed.data.guestMessage ?? undefined,
      p_special_requests: parsed.data.specialRequests ?? undefined,
    })
    .single();

  if (error || !data) {
    console.error("createHoldAction:", error?.message);
    return { ok: false, error: translate(error?.message) };
  }

  const booking = data as { booking_ref: string; hold_expires_at: string | null };

  /**
   * Keep the phone number, if the profile has none.
   *
   * Only filled in when missing: a number already on the profile is the one
   * the guest chose to keep, and a one-off booking contact should not quietly
   * overwrite it. Failure here is logged and ignored — a missing phone must
   * never cost somebody their hold, which is the thing protecting their dates.
   */
  if (parsed.data.guestPhone) {
    const { error: phoneError } = await supabase
      .from("profiles")
      .update({ phone_e164: parsed.data.guestPhone })
      .eq("id", session.userId)
      .is("phone_e164", null);

    if (phoneError) console.warn("createHoldAction: could not save phone —", phoneError.message);
  }

  return { ok: true, bookingRef: booking.booking_ref, holdExpiresAt: booking.hold_expires_at };
}

/* ---------------------------------------------------------------- payment */

export type PaymentResult =
  | {
      ok: true;
      /**
       * Opaque handle to the transaction this server just priced.
       *
       * Paystack Inline resumes it. The guest never leaves the site, and —
       * more importantly — the browser never supplies an amount: it was read
       * from the booking row before this ran.
       */
      accessCode: string;
      /** Hosted-page URL, kept as a fallback where the popup cannot run. */
      authorizationUrl: string;
      reference: string;
    }
  | { ok: false; error: string };

/**
 * Hand off to Paystack.
 *
 * Calls the EXISTING /api/payments/initialize rather than duplicating it: that
 * route already reads the amount from the booking row (never the request),
 * writes the payment record and handles idempotency. Re-implementing it here
 * would be a second place for the amount to be got wrong.
 */
export async function initializePaymentAction(bookingRef: string): Promise<PaymentResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue." };

  const hdrs = await headers();

  /**
   * The request's OWN host, not the configured site URL.
   *
   * This is a loopback call to our own route, so the only origin that is
   * certainly reachable is the one this request arrived on. It read
   * NEXT_PUBLIC_SITE_URL first, which is set to http://localhost:3000 — and
   * when the dev server is on 3001 (as it is whenever 3000 is taken) the
   * action called a port with nothing listening and every payment failed with
   * "We could not start the payment".
   *
   * The same trap exists in production behind a proxy or on a preview
   * deployment, where the canonical site URL is not the host actually serving
   * the request.
   *
   * NEXT_PUBLIC_SITE_URL remains the fallback for any context with no host
   * header, and is still the right source for canonical and emailed links —
   * those must point at the real site, which is the opposite requirement.
   */
  const host = hdrs.get("host");
  const origin = host
    ? `${hdrs.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`
    : (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000");

  // Cookies have to be forwarded explicitly: a server-to-server fetch carries
  // no browser cookie jar, and the route authenticates the caller.
  const res = await fetch(`${origin}/api/payments/initialize`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      cookie: hdrs.get("cookie") ?? "",
      "x-forwarded-for": clientIp(hdrs),
    },
    /**
     * The reference and nothing else.
     *
     * The route's body schema is `.strict()` — deliberately, so a client
     * cannot smuggle in a field that touches money — and it rejected the
     * `idempotencyKey` this used to send with
     * `Unrecognized key: "idempotencyKey"`. Every payment failed with a
     * message that pointed at nothing a guest could act on.
     *
     * The key was never read: the route derives its own payment reference
     * from the booking, which is what makes a retry land on the same payment
     * rather than a new one.
     */
    body: JSON.stringify({ bookingRef }),
    cache: "no-store",
  });

  const body = (await res.json().catch(() => null)) as
    | { authorizationUrl?: string; accessCode?: string; reference?: string; error?: { message?: string } }
    | null;

  if (!res.ok || !body?.accessCode) {
    console.error("initializePaymentAction:", res.status, body);
    return {
      ok: false,
      error: body?.error?.message ?? "We could not start the payment. Try again.",
    };
  }

  return {
    ok: true,
    // Inline resumes this transaction; the URL is kept as a fallback for a
    // browser that cannot run the popup.
    accessCode: body.accessCode,
    authorizationUrl: body.authorizationUrl ?? "",
    reference: body.reference ?? "",
  };
}

/* ----------------------------------------------------------------- errors */

/**
 * Database errors → something a guest can act on.
 *
 * Raw Postgres messages describe our schema and mean nothing to a reader;
 * 23P01 in particular is the exclusion constraint doing its job, and "those
 * dates have just been taken" is the honest translation.
 */
function translate(message: string | undefined): string {
  if (!message) return "Something went wrong. Try again.";

  if (/23P01|exclusion|no_overlap/i.test(message)) {
    return "Those dates have just been booked by someone else. Choose different dates.";
  }
  if (/quote_expired|expired/i.test(message)) {
    return "Your quote expired. Check availability again for current prices.";
  }
  if (/unit_not_available|no_availability/i.test(message)) {
    return "That room type is not available for those dates.";
  }
  if (/max_occupancy|occupancy/i.test(message)) {
    return "That is more guests than this room type sleeps.";
  }
  if (/min_nights|minimum/i.test(message)) {
    return "That stay is shorter than this property's minimum.";
  }
  if (/insufficient_privilege|42501/i.test(message)) {
    return "Sign in to continue with this booking.";
  }
  return "We could not hold those dates. Try again.";
}

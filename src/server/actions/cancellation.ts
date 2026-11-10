"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { CURRENCIES, type CurrencyCode } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

/**
 * Cancelling a booking.
 *
 * Both cancel forms — guest and host — called a setTimeout and reported a
 * refund amount. No booking had ever been cancelled and no refund had ever
 * been recorded, while the guest was told money was on its way.
 *
 * The refund is NEVER computed here. `cancel_booking` returns the amount it
 * actually recorded, and that is the figure shown. A number calculated in
 * TypeScript alongside one calculated in SQL is two sources of truth for the
 * same money, and they drift the first time either changes.
 */

const Input = z.object({
  bookingRef: z.string().regex(/^[A-Z0-9-]{4,40}$/, "Invalid booking reference"),
  reason: z.string().trim().max(1000).optional(),
});

export type CancelResult =
  | { ok: true; refundMinor: number; currency: CurrencyCode; cancelledBy: string }
  | { ok: false; error: string };

/**
 * The listing currency as a known code.
 *
 * `bookings.listing_currency` is a char(3) and the database does not constrain
 * it to the set the formatter knows. Falling back to NGN rather than casting
 * blindly means an unexpected code renders as the platform default instead of
 * throwing in the middle of telling a guest about their refund.
 */
function toCurrency(value: unknown): CurrencyCode {
  const code = String(value ?? "").toUpperCase();
  return code in CURRENCIES ? (code as CurrencyCode) : "NGN";
}

export async function cancelBookingAction(input: z.infer<typeof Input>): Promise<CancelResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to cancel this booking." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details and try again." };
  }

  const limit = await rateLimit("booking:cancel", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many attempts. Give it a moment." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cancel_booking", {
    p_booking_ref: parsed.data.bookingRef,
    p_reason: parsed.data.reason,
  });

  if (error) {
    console.error("cancelBookingAction:", error.message);
    return { ok: false, error: translate(error.message) };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { ok: false, error: "We couldn't cancel this booking. Try again." };

  revalidatePath("/trips");
  revalidatePath(`/trips/${parsed.data.bookingRef}`);
  revalidatePath("/host/reservations");
  revalidatePath(`/host/reservations/${parsed.data.bookingRef}`);

  return {
    ok: true,
    refundMinor: Number(row.refund_minor ?? 0),
    currency: toCurrency(row.currency),
    cancelledBy: String(row.cancelled_by_side ?? ""),
  };
}

export type PreviewResult =
  | { ok: true; refundMinor: number; totalMinor: number; currency: CurrencyCode }
  | { ok: false; error: string };

/**
 * What the guest is shown before they confirm.
 *
 * Backed by `preview_cancellation`, which calls the SAME refund function as
 * the cancellation itself — so the figure on the confirmation screen and the
 * figure actually refunded cannot disagree.
 */
export async function previewCancellationAction(bookingRef: string): Promise<PreviewResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to view this booking." };
  if (!/^[A-Z0-9-]{4,40}$/.test(bookingRef)) {
    return { ok: false, error: "Invalid booking reference" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("preview_cancellation", {
    p_booking_ref: bookingRef,
  });

  if (error) {
    console.error("previewCancellationAction:", error.message);
    return { ok: false, error: translate(error.message) };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { ok: false, error: "We couldn't find that booking." };

  return {
    ok: true,
    refundMinor: Number(row.refund_minor ?? 0),
    totalMinor: Number(row.total_minor ?? 0),
    currency: toCurrency(row.currency),
  };
}

function translate(message: string): string {
  if (/booking_not_cancellable/i.test(message)) {
    return "This booking can no longer be cancelled.";
  }
  if (/booking_not_found/i.test(message)) {
    return "We couldn't find that booking.";
  }
  if (/42501|insufficient_privilege|row-level security/i.test(message)) {
    return "You don't have permission to cancel this booking.";
  }
  return "We couldn't cancel this booking. Try again, or contact support.";
}

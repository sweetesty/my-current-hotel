"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { dispatchNotificationsNow } from "@/server/notifications/dispatch-now";

/**
 * Asking to move a booking, and the host answering.
 *
 * The form said "The host has been notified. Your current dates stay held
 * until they respond." Nothing was stored and nobody was notified — a guest
 * whose flight had moved believed their host was dealing with it.
 *
 * No price is accepted from the client. `request_booking_change` re-quotes
 * through create_quote, so the figure the host sees is one the pricing engine
 * produced, not one the browser sent.
 */

const RequestInput = z.object({
  bookingRef: z.string().regex(/^[A-Z0-9-]{4,40}$/, "Invalid booking reference"),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a check-in date"),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a check-out date"),
  adults: z.number().int().min(1).max(50),
  children: z.number().int().min(0).max(50),
  message: z.string().trim().max(1000).optional(),
});

export type ChangeRequestResult =
  | { ok: true; requestId: string; quotedTotalMinor: number; deltaMinor: number }
  | { ok: false; error: string };

export async function requestBookingChangeAction(
  input: z.infer<typeof RequestInput>,
): Promise<ChangeRequestResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to request a change." };

  const parsed = RequestInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the dates and try again." };
  }

  if (parsed.data.checkOut <= parsed.data.checkIn) {
    return { ok: false, error: "Check-out has to be after check-in." };
  }

  const limit = await rateLimit("booking:quote", session.userId);
  if (!limit.success) return { ok: false, error: "Too many requests just now. Give it a moment." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("request_booking_change", {
    p_booking_ref: parsed.data.bookingRef,
    p_check_in: parsed.data.checkIn,
    p_check_out: parsed.data.checkOut,
    p_adults: parsed.data.adults,
    p_children: parsed.data.children,
    p_message: parsed.data.message,
  });

  if (error) {
    console.error("requestBookingChangeAction:", error.message);
    return { ok: false, error: translate(error.message) };
  }

  const row = data as { id: string; quoted_total_minor: number; delta_minor: number } | null;
  if (!row) return { ok: false, error: "We couldn't send that request. Try again." };

  revalidatePath(`/trips/${parsed.data.bookingRef}`);
  revalidatePath("/host/reservations");

  return {
    ok: true,
    requestId: row.id,
    quotedTotalMinor: Number(row.quoted_total_minor),
    deltaMinor: Number(row.delta_minor),
  };
}

export type DecisionResult = { ok: true } | { ok: false; error: string };

/**
 * The host's answer.
 *
 * Accepting moves the dates against the exclusion constraint, so a clash with
 * another booking rolls the whole decision back rather than producing two
 * reservations for one room.
 */
export async function decideBookingChangeAction(
  requestId: string,
  accept: boolean,
  note?: string,
): Promise<DecisionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to respond." };
  if (!z.uuid().safeParse(requestId).success) {
    return { ok: false, error: "We couldn't find that request." };
  }

  const limit = await rateLimit("booking:cancel", session.userId);
  if (!limit.success) return { ok: false, error: "Too many attempts. Give it a moment." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_booking_change", {
    p_request_id: requestId,
    p_accept: accept,
    p_note: note?.trim() || undefined,
  });

  if (error) {
    console.error("decideBookingChangeAction:", error.message);
    return { ok: false, error: translate(error.message) };
  }

  revalidatePath("/host/reservations");
  revalidatePath("/trips");
  return { ok: true };
}

function translate(message: string): string {
  // 23P01 is the exclusion constraint: the new dates are taken.
  if (/23P01|conflicting key value|exclusion/i.test(message)) {
    return "Those dates have since been booked. The original dates are unchanged.";
  }
  if (/dates_unavailable|unavailable/i.test(message)) {
    return "Those dates aren't available on this listing.";
  }
  if (/booking_not_changeable/i.test(message)) {
    return "This booking can't be changed any more.";
  }
  if (/cannot_move_into_the_past/i.test(message)) {
    return "Pick a check-in date that hasn't passed.";
  }
  if (/request_already_decided/i.test(message)) {
    return "That request has already been answered.";
  }
  if (/change_requests_one_open|duplicate key/i.test(message)) {
    return "You already have a change request waiting on this booking.";
  }
  if (/42501|insufficient_privilege|row-level security/i.test(message)) {
    return "You don't have permission to do that.";
  }
  if (/min_nights|max_nights/i.test(message)) {
    return "Those dates don't meet the minimum or maximum stay for this listing.";
  }
  return "We couldn't process that change. Try again.";
}

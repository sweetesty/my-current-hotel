"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * Submitting a review.
 *
 * The form called a setTimeout, so no review had ever been written — while the
 * listing pages rendered seeded ones, which made the gap invisible.
 *
 * WHY A DIRECT INSERT rather than an RPC, unlike bookings and cancellations:
 * a review is ONE row, and every rule that governs it already lives in the
 * database —
 *
 *   reviews_insert policy      author_id must equal auth.uid()
 *   enforce_review_eligibility the stay must have happened, the author must
 *                              have been party to it, and the 14-day window
 *                              must still be open
 *   reviews_double_blind       neither side sees the other's until both have
 *                              submitted or the window closes
 *   reviews_rating_rollup      the property's average is recalculated
 *
 * An RPC would add a layer that re-states those rules in a second place. The
 * multi-row operations needed one because a half-written booking is corrupt;
 * a review cannot be half-written.
 */

const ReviewInput = z.object({
  bookingRef: z.string().regex(/^MCH-[A-Z0-9-]+$/, "Invalid booking reference"),
  ratingOverall: z.number().min(1).max(5),
  cleanliness: z.number().min(1).max(5).optional(),
  accuracy: z.number().min(1).max(5).optional(),
  checkIn: z.number().min(1).max(5).optional(),
  communication: z.number().min(1).max(5).optional(),
  location: z.number().min(1).max(5).optional(),
  value: z.number().min(1).max(5).optional(),
  // 20, matching the form's stated "At least 20 characters". A stricter
  // server rule means a guest writes something the form accepted and is
  // rejected on submit, with no way to tell what changed.
  body: z
    .string()
    .trim()
    .min(20, "Write at least a sentence — 20 characters minimum")
    .max(4000),
  /** Seen only by the subject and by moderators, never published. */
  privateNote: z.string().trim().max(1000).optional(),
  tripType: z.enum(["solo", "couple", "family", "business", "friends"]).optional(),
});

export type ReviewResult = { ok: true } | { ok: false; error: string };

export async function submitReviewAction(input: z.infer<typeof ReviewInput>): Promise<ReviewResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to leave a review." };

  const parsed = ReviewInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check your review and try again." };
  }

  const limit = await rateLimit("review:submit", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many reviews submitted. Try again later." };
  }

  const supabase = await createClient();

  /**
   * Resolve the booking through RLS.
   *
   * A reference belonging to somebody else simply does not come back, so
   * "not yours" and "does not exist" are indistinguishable — a reference
   * cannot be probed to learn whether it is real.
   */
  const { data: booking } = await supabase
    .from("bookings")
    .select("id, property_id, guest_id, host_id")
    .eq("booking_ref", parsed.data.bookingRef)
    .maybeSingle();

  if (!booking) return { ok: false, error: "We could not find that booking." };

  /**
   * The subject is the OTHER party, derived here rather than accepted from
   * the caller. Taking it from the client would let someone attach a review
   * to a person who was never involved.
   */
  const isGuest = booking.guest_id === session.userId;
  const subjectId = isGuest ? booking.host_id : booking.guest_id;

  const { error } = await supabase.from("reviews").insert({
    booking_id: booking.id,
    property_id: booking.property_id,
    author_id: session.userId,
    subject_id: subjectId,
    review_type: isGuest ? "guest_to_host" : "host_to_guest",
    rating_overall: parsed.data.ratingOverall,
    rating_cleanliness: parsed.data.cleanliness ?? null,
    rating_accuracy: parsed.data.accuracy ?? null,
    rating_checkin: parsed.data.checkIn ?? null,
    rating_communication: parsed.data.communication ?? null,
    rating_location: parsed.data.location ?? null,
    rating_value: parsed.data.value ?? null,
    body: parsed.data.body,
    private_note: parsed.data.privateNote ?? null,
    trip_type: parsed.data.tripType ?? null,
    locale: "en",
    // `pending`, not `published`. The double-blind trigger decides when it
    // becomes visible; setting it here would defeat the whole mechanism.
    status: "pending",
    submitted_at: new Date().toISOString(),
  });

  if (error) {
    console.error("submitReviewAction:", error.message);
    return { ok: false, error: translate(error.message) };
  }

  revalidatePath(`/trips/${parsed.data.bookingRef}`);
  revalidatePath("/reviews");

  return { ok: true };
}

/**
 * Database errors → something the author can act on.
 *
 * The eligibility trigger raises specific codes; a raw message names our
 * schema and tells a guest nothing about what to do next.
 */
function translate(message: string): string {
  if (/review_window_closed/i.test(message)) {
    return "The review window for this stay has closed. Reviews can be left for 14 days after check-out.";
  }
  // These two are the exact strings raised by enforce_review_eligibility.
  // My first version guessed at the wording and matched neither, so a guest
  // hitting a closed window would have been told "try again" forever.
  if (/author_did_not_stay_here|author_did_not_host_this_stay/i.test(message)) {
    return "You can only review a stay you were part of.";
  }
  if (/only_completed_stays_can_be_reviewed/i.test(message)) {
    return "You can review this stay once it has finished.";
  }
  if (/booking_not_found/i.test(message)) {
    return "We could not find that booking.";
  }
  if (/duplicate key|unique/i.test(message)) {
    return "You have already reviewed this stay.";
  }
  if (/42501|row-level security/i.test(message)) {
    return "You are not able to review this stay.";
  }
  return "We could not save your review. Try again.";
}

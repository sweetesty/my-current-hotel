"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * Saving the listing editor.
 *
 * The editor called a setTimeout and reported "Listing saved", so a corrected
 * price or address was discarded while the host was told it was live. That is
 * worse than an error: a visible failure gets retried, a silent one does not.
 *
 * Everything that decides what a guest is charged or shown is re-validated
 * here and applied by `update_listing` in one transaction.
 */

const Patch = z.object({
  content: z
    .object({
      title: z.string().trim().min(8).max(120).optional(),
      summary: z.string().trim().max(400).optional(),
      description: z.string().trim().max(8000).optional(),
      neighbourhood: z.string().trim().max(2000).optional(),
      gettingAround: z.string().trim().max(2000).optional(),
    })
    .optional(),

  location: z
    .object({
      addressLine1: z.string().trim().min(3).max(200).optional(),
      city: z.string().trim().min(2).max(120).optional(),
      postalCode: z.string().trim().max(20).optional(),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
    })
    .optional(),

  propertyType: z.string().optional(),
  bookingMode: z.enum(["instant", "request"]).optional(),
  cancellationTier: z.enum(["flexible", "moderate", "strict", "non_refundable"]).optional(),

  minNights: z.number().int().min(1).max(365).optional(),
  maxNights: z.number().int().min(1).max(365).optional(),
  checkInFrom: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
  checkOutBy: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),

  // Booleans only. `unknown` would let arbitrary nested JSON through into a
  // jsonb column that the listing page renders.
  houseRules: z.record(z.string(), z.boolean()).optional(),
  amenities: z.array(z.string()).max(80).optional(),

  pricing: z
    .object({
      // Minor units, always integers. A float here is how a price becomes
      // 4999.999999 three conversions later.
      baseNightly: z.number().int().min(100).max(1_000_000_00).optional(),
      cleaningFee: z.number().int().min(0).max(1_000_000_00).optional(),
      // Weekly/monthly discounts are absent on purpose: there is no storage
      // for them and no quote reads them. See the note in 0029.
    })
    .optional(),
});

export type SaveListingResult = { ok: true } | { ok: false; error: string };

export async function saveListingAction(
  propertyId: string,
  patch: z.infer<typeof Patch>,
): Promise<SaveListingResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to edit this listing." };

  if (!z.uuid().safeParse(propertyId).success) {
    return { ok: false, error: "That listing could not be found." };
  }

  const parsed = Patch.safeParse(patch);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      error: `${issue?.path.join(".") ?? "Something"} is not valid: ${issue?.message ?? ""}`.trim(),
    };
  }

  // Cross-field rule Zod cannot express per-field: a maximum below the
  // minimum makes the listing unbookable for every date, silently.
  const { minNights, maxNights } = parsed.data;
  if (minNights && maxNights && maxNights < minNights) {
    return { ok: false, error: "The maximum stay cannot be shorter than the minimum stay." };
  }

  const limit = await rateLimit("listing:save", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many saves just now. Give it a moment." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("update_listing", {
    p_property_id: propertyId,
    p_patch: parsed.data,
  });

  if (error) {
    console.error("saveListingAction:", error.message);
    return { ok: false, error: translate(error.message) };
  }

  const slug = (data as { slug?: string } | null)?.slug;
  revalidatePath(`/host/listings/${propertyId}`);
  revalidatePath("/host/listings");
  if (slug) revalidatePath(`/rooms/${slug}`);

  return { ok: true };
}

/**
 * Submitting a draft for review.
 *
 * Also a setTimeout toast — a host could finish a listing, be told it was
 * submitted, and it would sit in `draft` forever with nobody aware it was
 * waiting.
 *
 * A plain UPDATE is right here: it is one column on one row, and both guards
 * already exist. `properties_update_host` restricts it to listings this host
 * manages, and app.enforce_property_transition permits draft → pending_review
 * while refusing draft → approved or draft → published. The host moves it to
 * the queue; they cannot move it through the queue.
 */
export async function submitForReviewAction(propertyId: string): Promise<SaveListingResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to submit this listing." };
  if (!z.uuid().safeParse(propertyId).success) {
    return { ok: false, error: "That listing could not be found." };
  }

  const limit = await rateLimit("listing:save", session.userId);
  if (!limit.success) return { ok: false, error: "Too many attempts. Give it a moment." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("properties")
    .update({ status: "pending_review" })
    .eq("id", propertyId)
    // Without this, resubmitting an already-queued listing would reset its
    // submitted_at and send it to the back of the queue.
    .in("status", ["draft", "changes_requested"])
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("submitForReviewAction:", error.message);
    return { ok: false, error: translate(error.message) };
  }
  if (!data) {
    return { ok: false, error: "This listing isn't in a state that can be submitted." };
  }

  revalidatePath(`/host/listings/${propertyId}`);
  revalidatePath("/host/listings");
  revalidatePath("/admin/moderation/listings");
  return { ok: true };
}

function translate(message: string): string {
  if (/moderation_requires_admin|listing_must_be_approved/i.test(message)) {
    return "Only our review team can approve a listing.";
  }
  if (/illegal_property_transition/i.test(message)) {
    return "This listing can't move to that state from where it is now.";
  }
  if (/listing_is_under_review/i.test(message)) {
    return "This listing is being reviewed. You can edit it again once that's done.";
  }
  if (/listing_is_archived/i.test(message)) {
    return "Archived listings can't be edited.";
  }
  if (/property_not_found/i.test(message)) {
    return "That listing could not be found.";
  }
  if (/42501|insufficient_privilege|row-level security/i.test(message)) {
    return "You don't have permission to edit this listing.";
  }
  return "We couldn't save your changes. Try again.";
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

/**
 * A host taking their own listing down, or putting it back up.
 *
 * Creating and editing were theirs; withdrawing was not. `archived` and
 * `deleted_at` both existed and only the admin moderation screen could reach
 * either — so a host whose flat was sold had to ask somebody, and guests
 * kept booking until that somebody replied.
 *
 * Every rule lives in set_my_listing_status: ownership, the lock while a
 * listing is under review, and the refusal to archive over a confirmed
 * booking. This translates what comes back into something a host can act on.
 *
 * There is no delete, on purpose. A listing's bookings, payments, payouts
 * and reviews are other people's records as much as the host's; removing the
 * row would orphan every one of them.
 */

const Input = z.object({
  propertyId: z.uuid(),
  status: z.enum(["published", "unpublished", "archived"]),
});

export type ListingStatusResult = { ok: true } | { ok: false; error: string };

export async function setListingStatusAction(
  input: z.input<typeof Input>,
): Promise<ListingStatusResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That request is not valid." };

  const supabase = await createClient();

  const { error } = await supabase.rpc("set_my_listing_status", {
    p_property_id: parsed.data.propertyId,
    p_status: parsed.data.status,
  });

  if (error) {
    const message = error.message ?? "";

    /**
     * The live-bookings refusal names its count in the message, because the
     * number is the actionable part: "cancel one booking" is a different
     * afternoon from "cancel eleven".
     */
    const live = /has_live_bookings: (\d+)/.exec(message);
    if (live) {
      const n = Number(live[1]);
      return {
        ok: false,
        error: `This listing still has ${n} booking${n === 1 ? "" : "s"} to honour. Unpublish it instead — guests who have already booked keep their stay — and archive it once they have checked out.`,
      };
    }

    if (/not_your_listing/.test(message)) {
      return { ok: false, error: "This is not your listing." };
    }
    if (/listing_is_locked/.test(message)) {
      return {
        ok: false,
        error: "This listing is being reviewed. You can change it once a decision is recorded.",
      };
    }
    if (/listing_not_found/.test(message)) {
      return { ok: false, error: "We could not find that listing." };
    }

    console.error("setListingStatusAction:", message);
    return { ok: false, error: "We could not change this listing. Please try again." };
  }

  revalidatePath("/host/listings");
  revalidatePath(`/host/listings/${parsed.data.propertyId}`);
  revalidatePath("/search");

  return { ok: true };
}

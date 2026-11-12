"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";

/**
 * Removing a saved card.
 *
 * The Remove button had nothing to remove: the page built its "saved payment
 * methods" by grouping the guest's bookings BY CURRENCY and labelling each
 * group "Card ending ••••" with no digits.
 *
 * The real reusable thing is the Paystack authorization_code, which every
 * successful payment has carried all along. Removing it marks it unusable
 * for future charges — Paystack offers no delete, so refusing to use it IS
 * the removal. The payment rows stay: they are records of charges that really
 * happened and do not disappear because a card was removed.
 */

const Input = z.object({
  authorizationCode: z.string().trim().min(1).max(200),
});

export type ForgetCardResult = { ok: true } | { ok: false; error: string };

export async function forgetSavedCardAction(
  input: z.input<typeof Input>,
): Promise<ForgetCardResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That card could not be removed." };

  const supabase = await createClient();

  const { error } = await supabase.rpc("forget_saved_card", {
    p_authorization_code: parsed.data.authorizationCode,
  });

  if (error) {
    console.error("forgetSavedCardAction:", describeDbError(error));

    if (error.message.includes("no saved card")) {
      return { ok: false, error: "That card has already been removed." };
    }
    return { ok: false, error: "We couldn't remove that just now." };
  }

  revalidatePath("/account/payments");
  return { ok: true };
}

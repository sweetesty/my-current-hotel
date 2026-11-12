"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * Creating a saved list.
 *
 * The form waited 400ms and announced "List created". Nothing was written, so
 * the list was gone before the redirect finished — and the page it redirected
 * to was reading fixtures anyway, which is why the illusion held.
 */

const Input = z.object({
  name: z.string().trim().min(1, "Give the list a name").max(80),
  /**
   * Public means ANYONE WITH THE LINK, and the form says so.
   *
   * Default private, and never inferred: a list of places somebody is
   * considering staying is more revealing than it looks — it can disclose
   * travel plans, a budget, and where they will not be at home.
   */
  isPublic: z.boolean().default(false),
});

export type CreateWishlistResult =
  | { ok: true; id: string }
  | { ok: false; error: string };

export async function createWishlistAction(
  input: z.input<typeof Input>,
): Promise<CreateWishlistResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to create a list." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check those details." };
  }

  const limit = await rateLimit("listing:save", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many lists just now. Give it a moment." };
  }

  const supabase = await createClient();

  /**
   * user_id is pinned to the session, not taken from the form.
   *
   * RLS would refuse another id anyway; setting it here means the refusal is
   * never the only thing standing between a caller and somebody else's
   * account.
   */
  const { data, error } = await supabase
    .from("wishlists")
    .insert({
      user_id: session.userId,
      name: parsed.data.name,
      is_public: parsed.data.isPublic,
    })
    .select("id")
    .single();

  if (error) {
    console.error("createWishlistAction:", error.message);
    return { ok: false, error: "We couldn't create that list. Try again." };
  }

  revalidatePath("/wishlists");
  return { ok: true, id: data.id as string };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";

/**
 * A host replying to a review.
 *
 * The reply box worked, the Post button worked, and the toast said "Response
 * published — guests see your reply directly beneath their review." Nothing
 * was stored. The reply vanished on reload, and the host believed they had
 * answered a complaint that still sits unanswered under their listing.
 *
 * public.review_responses has existed since 0006 with an RLS policy keyed on
 * author_id. Only the write was missing.
 */

const Input = z.object({
  reviewId: z.uuid(),
  body: z.string().trim().min(1, "Write a reply first").max(2000),
});

export type ReviewReplyResult = { ok: true } | { ok: false; error: string };

export async function postReviewReplyAction(
  input: z.input<typeof Input>,
): Promise<ReviewReplyResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to reply." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check your reply." };
  }

  const supabase = await createClient();

  /**
   * author_id comes from the SESSION.
   *
   * The RLS policy requires author_id = auth.uid() in the WITH CHECK, so a
   * forged one is refused — but not sending one means there is nothing to
   * forge, and the refusal never has to happen.
   */
  const { error } = await supabase.from("review_responses").insert({
    review_id: parsed.data.reviewId,
    author_id: session.userId,
    body: parsed.data.body,
  });

  if (error) {
    console.error("postReviewReplyAction:", describeDbError(error));

    // One reply per review: the table is keyed on review_id.
    if (error.code === "23505") {
      return { ok: false, error: "You have already replied to this review." };
    }
    if (error.code === "42501") {
      return { ok: false, error: "You can only reply to reviews of your own listings." };
    }
    return { ok: false, error: "Your reply didn't post. Try again." };
  }

  revalidatePath("/host/reviews");
  return { ok: true };
}

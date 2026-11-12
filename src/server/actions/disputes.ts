"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";
import { dispatchNotificationsNow } from "@/server/notifications/dispatch-now";

/**
 * An admin ruling on a dispute.
 *
 * resolve_dispute (0082) owns the consequences: awarding to the guest refunds
 * through refund_booking_payment so there is one set of refund rules, and
 * awarding to the host moves nothing because the money is already apportioned
 * to them.
 */

const Input = z.object({
  disputeId: z.uuid(),
  outcome: z.enum(["guest", "host", "split"]),
  /** Minor units. Required for a split, ignored when awarding to the host. */
  amountMinor: z.number().int().positive().optional(),
  note: z.string().trim().min(1, "Give a reason — both sides are told").max(1000),
});

export type DisputeResult = { ok: true } | { ok: false; error: string };

export async function resolveDisputeAction(
  input: z.input<typeof Input>,
): Promise<DisputeResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check that and try again." };
  }

  const supabase = await createClient();

  const { error } = await supabase.rpc("resolve_dispute", {
    p_dispute_id: parsed.data.disputeId,
    p_outcome: parsed.data.outcome,
    p_amount_minor: parsed.data.amountMinor,
    p_note: parsed.data.note,
  });

  if (error) {
    console.error("resolveDisputeAction:", describeDbError(error));

    if (error.message.includes("already resolved")) {
      return { ok: false, error: "This dispute has already been decided." };
    }
    if (error.message.includes("no settled payment")) {
      return {
        ok: false,
        error:
          "There is no settled payment on this booking to refund from. " +
          "Check the payment before awarding anything to the guest.",
      };
    }
    if (error.message.includes("insufficient_privilege")) {
      return { ok: false, error: "This is an admin action." };
    }
    return { ok: false, error: describeDbError(error) };
  }

  await dispatchNotificationsNow();

  revalidatePath("/admin/finance/disputes");
  return { ok: true };
}

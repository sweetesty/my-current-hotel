"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { describeDbError } from "@/lib/db-error";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { dispatchNotificationsNow } from "@/server/notifications/dispatch-now";

/**
 * Bank transfer: the guest's side.
 *
 * Submitting proof is a CLAIM, not a payment. The booking moves to
 * `processing` so nothing expires it and both parties can see something is in
 * flight — and that is all. It stays unpaid, the ledger is untouched and no
 * host payout becomes eligible until an admin verifies the claim against the
 * bank statement. See 0054.
 */

const Input = z.object({
  bookingRef: z.string().trim().min(1).max(32),
  /** Path in the private transfer-proofs bucket, written by the uploader. */
  proofPath: z.string().trim().min(1).max(512),
  /**
   * What the guest says they sent, in minor units.
   *
   * Recorded for the admin to compare against the statement. It never sets
   * the price: settlement always uses the booking's own total, so a claim for
   * the wrong amount is a reason to reject rather than a way to pay less.
   */
  claimedAmountMinor: z.coerce.number().int().positive(),
  bankReference: z.string().trim().max(64).optional(),
  senderName: z.string().trim().max(120).optional(),
  note: z.string().trim().max(500).optional(),
});

export type SubmitTransferResult = { ok: true } | { ok: false; error: string };

export async function submitTransferClaimAction(
  input: z.input<typeof Input>,
): Promise<SubmitTransferResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to confirm your transfer." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check those details." };
  }

  const limit = await rateLimit("payment:initialize", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many attempts just now. Give it a moment." };
  }

  const v = parsed.data;

  /**
   * The path must be inside the caller's own folder.
   *
   * Storage policy enforces it on upload and the RPC checks it again. This is
   * the third place, and it is the cheapest: it stops a malformed path
   * reaching the database at all.
   */
  if (v.proofPath.includes("..") || v.proofPath.split("/")[0] !== session.userId) {
    return { ok: false, error: "That receipt could not be attached." };
  }

  const supabase = await createClient();

  const { error } = await supabase.rpc("submit_transfer_claim", {
    p_booking_ref: v.bookingRef,
    p_proof_path: v.proofPath,
    p_claimed_amount_minor: v.claimedAmountMinor,
    p_bank_reference: v.bankReference ?? undefined,
    p_sender_name: v.senderName ?? undefined,
    p_note: v.note ?? undefined,
  });

  if (error) {
    console.error("submitTransferClaimAction:", describeDbError(error));

    /**
     * The database's own messages are shown where they are actionable.
     *
     * "This booking is not awaiting payment" tells a guest something true and
     * useful; a generic failure would leave them re-uploading a receipt
     * against a booking that is already paid.
     */
    const message = error.message ?? "";
    if (/not awaiting payment|no longer active|booking not found/i.test(message)) {
      return { ok: false, error: message };
    }
    return { ok: false, error: "We couldn't record that transfer. Try again." };
  }


  /**
   * Send the queued messages now rather than on the next sweep.
   *
   * The trigger has already written the notification rows; this kicks the
   * dispatcher so a confirmation arrives while the guest is still looking at
   * the screen. Fire-and-forget — see dispatch-now.
   */
  await dispatchNotificationsNow();

  revalidatePath(`/trips/${v.bookingRef}`);
  revalidatePath("/trips");
  return { ok: true };
}

/* ------------------------------------------------------------------ admin -- */

const DecisionInput = z.object({
  claimId: z.string().uuid(),
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
});

export type DecideTransferResult =
  | { ok: true; status: "verified" | "rejected" }
  | { ok: false; error: string };

/**
 * An admin verifies or rejects a claim.
 *
 * Approval runs settle_booking_payment — the same function the Paystack
 * webhook calls — so a transfer-paid booking is confirmed and ledgered by
 * exactly the same code path as a card-paid one. The admin check lives in the
 * database, not here: this action is a thin caller, and the function refuses
 * anybody without an admin role regardless of how it is reached.
 */
export async function decideTransferClaimAction(
  input: z.input<typeof DecisionInput>,
): Promise<DecideTransferResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to review transfers." };

  const parsed = DecisionInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That decision could not be recorded." };

  const supabase = await createClient();

  const { data, error } = await supabase.rpc("decide_transfer_claim", {
    p_claim_id: parsed.data.claimId,
    p_approve: parsed.data.approve,
    p_note: parsed.data.note ?? undefined,
  });

  if (error) {
    console.error("decideTransferClaimAction:", describeDbError(error));
    if (/admin only/i.test(error.message ?? "")) {
      return { ok: false, error: "You do not have permission to review transfers." };
    }
    if (/already been decided/i.test(error.message ?? "")) {
      return { ok: false, error: "Another admin has already decided this one." };
    }
    return { ok: false, error: "We couldn't record that decision. Try again." };
  }


  /**
   * Send the queued messages now rather than on the next sweep.
   *
   * The trigger has already written the notification rows; this kicks the
   * dispatcher so a confirmation arrives while the guest is still looking at
   * the screen. Fire-and-forget — see dispatch-now.
   */
  await dispatchNotificationsNow();

  revalidatePath("/admin/finance/transfers");
  return { ok: true, status: data as "verified" | "rejected" };
}

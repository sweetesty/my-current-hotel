import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";

import { createServiceClient } from "@/lib/supabase/server";

/**
 * Releases due host payouts.
 *
 * vercel.json has scheduled this hourly since the deployment config was
 * written, and the route did not exist. release_due_payouts() was therefore
 * never called by anything — so every payout would have sat in `scheduled`
 * forever and no host would ever have been paid.
 *
 * The RPC decides ELIGIBILITY; this route performs the transfer. That split is
 * deliberate: eligibility depends on booking state, dispute state and payout
 * account verification, all of which live in the database and are checked
 * there atomically. Re-deciding any of it here would be a second, weaker copy
 * of the same rules.
 *
 * A payout is eligible only when:
 *   - it is scheduled and its release time has passed (24h after check-in)
 *   - the payout account is verified and enabled
 *   - the guest actually checked in
 *   - NO dispute is open on any booking it covers
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;

  // Without a secret, allow only outside production. An unauthenticated
  // endpoint that moves money is not something to leave open.
  if (!secret) return process.env.NODE_ENV !== "production";

  const header = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;

  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = createServiceClient();

  /**
   * The RPC flips eligible payouts to `processing` and returns them. Doing
   * both in one statement means a second concurrent invocation cannot pick up
   * the same rows — the status change IS the claim.
   */
  const { data: due, error } = await db.rpc("release_due_payouts");

  if (error) {
    console.error("[payouts] release_due_payouts failed:", error.message);
    return NextResponse.json({ error: "Could not release payouts." }, { status: 500 });
  }

  const payouts = (due ?? []) as {
    payout_id: string;
    host_id: string;
    amount_minor: number;
    currency: string;
    recipient_code: string | null;
  }[];

  if (payouts.length === 0) {
    return NextResponse.json({ ok: true, released: 0, transferred: 0 });
  }

  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  const canTransfer = Boolean(secretKey) && !secretKey!.startsWith("sk_test_placeholder");

  let transferred = 0;
  let failed = 0;

  for (const payout of payouts) {
    /**
     * No recipient code means the host has not completed payout setup. Put it
     * back on hold rather than failing it — the money is still owed, and a
     * `failed` payout reads like a refused transfer rather than a missing
     * bank account.
     */
    if (!payout.recipient_code) {
      await db
        .from("payouts")
        .update({ status: "on_hold", hold_reason: "No verified payout account on file." })
        .eq("id", payout.payout_id);
      failed++;
      continue;
    }

    if (!canTransfer) {
      // Eligibility has been recorded; the transfer itself waits for live
      // credentials. Honest state rather than a silent success.
      await db
        .from("payouts")
        .update({ status: "on_hold", hold_reason: "Paystack transfers are not configured." })
        .eq("id", payout.payout_id);
      failed++;
      continue;
    }

    try {
      const res = await fetch("https://api.paystack.co/transfer", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          source: "balance",
          amount: payout.amount_minor,
          recipient: payout.recipient_code,
          currency: payout.currency,
          reason: `Host payout ${payout.payout_id}`,
          // Paystack dedupes on this, so a retried invocation cannot pay
          // twice for the same payout row.
          reference: `payout_${payout.payout_id}`,
        }),
        signal: AbortSignal.timeout(15_000),
      });

      const body = (await res.json().catch(() => ({}))) as {
        status?: boolean;
        message?: string;
        data?: { transfer_code?: string };
      };

      if (!res.ok || !body.status) {
        await db
          .from("payouts")
          .update({ status: "failed", failure_message: body.message ?? `HTTP ${res.status}` })
          .eq("id", payout.payout_id);
        failed++;
        continue;
      }

      /**
       * `processing`, not `paid`. Paystack transfers settle asynchronously;
       * the terminal state arrives on a `transfer.success` webhook. Marking
       * it paid here would tell a host their money had landed when it may
       * still be reversed.
       */
      await db
        .from("payouts")
        .update({ provider_transfer_code: body.data?.transfer_code ?? null })
        .eq("id", payout.payout_id);

      transferred++;
    } catch (err) {
      console.error("[payouts] transfer error:", err);
      await db
        .from("payouts")
        .update({
          status: "failed",
          failure_message: err instanceof Error ? err.message : "Network error",
        })
        .eq("id", payout.payout_id);
      failed++;
    }
  }

  return NextResponse.json({ ok: true, released: payouts.length, transferred, failed });
}

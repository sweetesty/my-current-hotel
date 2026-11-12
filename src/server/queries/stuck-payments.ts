import "server-only";

import { describeDbError } from "@/lib/db-error";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { verifyTransaction } from "@/server/payments/paystack";
import type { CurrencyCode } from "@/lib/format";

/**
 * Payments that are in doubt — money that may have left a guest's account
 * without their booking reflecting it.
 *
 * This exists because of a real one. A guest paid a ₦244,200 balance, the
 * amount check compared it against the booking's full total, and the
 * settlement was refused. The payment sat at Paystack as a successful charge
 * with nothing on our side acknowledging it, and the only reason anyone found
 * out is that the guest said so.
 *
 * That is the failure mode worth building for: not the bug, which is fixed,
 * but the class of it. Any payment path can fail after the money moves —
 * a provider outage mid-settlement, a constraint we did not anticipate, a
 * webhook that never arrives. What must never again be true is that the
 * customer is the detection mechanism.
 *
 * Two populations, both of which SHOULD be empty:
 *
 *   stuck     a payment we created that is not settled, where Paystack says
 *             the charge succeeded. Someone has paid and has nothing for it.
 *   disputed  a payment the webhook flagged because the amount or currency
 *             did not match what we asked for. Always a human's problem.
 */

export type StuckPayment = {
  paymentId: string;
  bookingRef: string;
  reference: string;
  status: string;
  amountMinor: number;
  currency: CurrencyCode;
  createdAt: string;
  guestName: string;
  guestEmail: string | null;
  /** What Paystack says right now, or why we could not ask. */
  providerStatus: string;
  providerAmountMinor: number | null;
  /** True when the provider confirms a successful charge we have not settled. */
  moneyTaken: boolean;
};

/**
 * Only payments older than this are considered.
 *
 * A payment created thirty seconds ago and not yet settled is a guest still
 * typing their card number, not an incident. Five minutes is long enough that
 * every normal path — inline modal, redirect, webhook — has had its chance.
 */
const GRACE_MINUTES = 5;

export async function getStuckPayments(): Promise<StuckPayment[]> {
  const supabase = await createClient();

  const { data: isAdmin } = await supabase.rpc("is_admin_caller");
  if (!isAdmin) {
    console.warn("getStuckPayments: called without an admin role");
    return [];
  }

  const service = createServiceClient();

  const cutoff = new Date(Date.now() - GRACE_MINUTES * 60_000).toISOString();

  const { data, error } = await service
    .from("payments")
    .select(
      `id, provider_reference, status, amount_minor, currency, created_at, booking_id,
       bookings ( booking_ref, guest_id, payment_status )`,
    )
    .in("status", ["requires_payment", "processing", "disputed", "failed"])
    .eq("provider", "paystack")
    .lt("created_at", cutoff)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    console.error("getStuckPayments:", describeDbError(error));
    return [];
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const rows = (data ?? []) as any[];

  /**
   * Ask the provider about each one.
   *
   * This is the whole point: our own record cannot tell us whether money
   * moved, because the bug being guarded against is precisely our record
   * being wrong. Only Paystack knows, so Paystack is asked — one call per
   * unsettled payment, on a list that should normally be empty.
   */
  const checked = await Promise.all(
    rows.map(async (row) => {
      let providerStatus = "unknown";
      let providerAmountMinor: number | null = null;

      try {
        const tx = await verifyTransaction(row.provider_reference as string);
        providerStatus = tx.status;
        providerAmountMinor = tx.amountMinor;
      } catch (err) {
        providerStatus = err instanceof Error ? `unreachable: ${err.message}` : "unreachable";
      }

      return { row, providerStatus, providerAmountMinor };
    }),
  );

  /**
   * Only the ones where money actually moved, plus anything disputed.
   *
   * An abandoned checkout is not an incident — it is the ordinary case of
   * somebody changing their mind, and a list full of them is a list nobody
   * reads.
   */
  const interesting = checked.filter(
    ({ row, providerStatus }) => providerStatus === "success" || row.status === "disputed",
  );

  const guestIds = [
    ...new Set(interesting.map(({ row }) => row.bookings?.guest_id).filter(Boolean)),
  ];

  const names = new Map<string, string>();
  const emails = new Map<string, string>();

  if (guestIds.length > 0) {
    const { data: profiles } = await service
      .from("profiles")
      .select("id, display_name")
      .in("id", guestIds as string[]);

    for (const p of profiles ?? []) {
      names.set(p.id as string, (p.display_name as string) ?? "Guest");
    }

    // The address is on the auth user, not the profile — the same reason the
    // notification dispatcher reads it there.
    for (const id of guestIds as string[]) {
      const { data: authUser } = await service.auth.admin.getUserById(id);
      if (authUser?.user?.email) emails.set(id, authUser.user.email);
    }
  }

  return interesting.map(({ row, providerStatus, providerAmountMinor }) => {
    const guestId = row.bookings?.guest_id as string | undefined;

    return {
      paymentId: row.id as string,
      bookingRef: (row.bookings?.booking_ref as string) ?? "",
      reference: row.provider_reference as string,
      status: row.status as string,
      amountMinor: Number(row.amount_minor ?? 0),
      currency: (row.currency ?? "NGN") as CurrencyCode,
      createdAt: row.created_at as string,
      guestName: guestId ? (names.get(guestId) ?? "Guest") : "Guest",
      guestEmail: guestId ? (emails.get(guestId) ?? null) : null,
      providerStatus,
      providerAmountMinor,
      moneyTaken: providerStatus === "success",
    };
  });
}

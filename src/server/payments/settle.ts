import "server-only";

import type { createServiceClient } from "@/lib/supabase/server";

/**
 * One place that decides HOW a verified payment settles.
 *
 * There are two settlement functions and they are not interchangeable:
 *
 *   settle_booking_payment   first payment on a booking. Confirms it and
 *                            credits the host, platform and tax authority
 *                            with the booking's full figures.
 *
 *   settle_booking_balance   a top-up on an already-confirmed booking, after
 *                            a date change made it dearer. Credits only the
 *                            DIFFERENCE, because the full credits have
 *                            already been posted once.
 *
 * Three call sites verify payments — the Paystack webhook, the guest's own
 * "check again" action, and an admin approving a bank transfer — and each
 * could pick the wrong one independently. Choosing here means they cannot
 * drift apart, and the choice is made from the booking's state in the
 * database rather than from anything the caller believes.
 *
 * Getting it wrong is not a soft failure: running the full settlement twice
 * posts a second complete set of credits against a part payment, and the
 * deferred balance constraint rejects the whole transaction at COMMIT —
 * after the guest's money has already left.
 */

type Service = ReturnType<typeof createServiceClient>;

export type SettlementDetails = {
  channel?: string | null;
  paidAt?: string | null;
  feesMinor?: number | null;
  authorizationCode?: string | null;
  cardBrand?: string | null;
  cardLast4?: string | null;
  cardBank?: string | null;
  cardCountry?: string | null;
};

export type SettlementOutcome =
  | { ok: true; kind: "initial" | "balance" }
  | { ok: false; error: string };

export async function settlePayment(
  service: Service,
  paymentId: string,
  details: SettlementDetails = {},
): Promise<SettlementOutcome> {
  /**
   * The booking's state decides, read fresh.
   *
   * A booking that is already `confirmed` has been settled once; anything
   * arriving against it now is a balance. Note this is read through the
   * SERVICE client — the caller has already established who is allowed to
   * trigger a settlement, and RLS would hide a booking from, say, the
   * webhook, which belongs to nobody.
   */
  const { data: payment, error } = await service
    .from("payments")
    .select("id, booking_id, bookings ( status, payment_status )")
    .eq("id", paymentId)
    .single();

  if (error || !payment) {
    return { ok: false, error: error?.message ?? "Payment not found." };
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const booking = (payment as any).bookings ?? {};
  const isBalance = booking.status === "confirmed";

  if (isBalance) {
    const { error: settleError } = await service.rpc("settle_booking_balance", {
      p_payment_id: paymentId,
      p_channel: details.channel ?? undefined,
      p_paid_at: details.paidAt ?? undefined,
      p_provider_fee_minor: details.feesMinor ?? undefined,
    });

    if (settleError) return { ok: false, error: settleError.message };
    return { ok: true, kind: "balance" };
  }

  const { error: settleError } = await service.rpc("settle_booking_payment", {
    p_payment_id: paymentId,
    p_channel: details.channel ?? undefined,
    p_paid_at: details.paidAt ?? undefined,
    p_provider_fee_minor: details.feesMinor ?? undefined,
    p_authorization_code: details.authorizationCode ?? undefined,
    p_card_brand: details.cardBrand ?? undefined,
    p_card_last4: details.cardLast4 ?? undefined,
    p_card_bank: details.cardBank ?? undefined,
    p_card_country: details.cardCountry ?? undefined,
  });

  if (settleError) return { ok: false, error: settleError.message };
  return { ok: true, kind: "initial" };
}

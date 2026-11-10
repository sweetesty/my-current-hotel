import "server-only";

import { cache } from "react";

import type { CurrencyCode } from "@/lib/format";
import type { Payout, PayoutStatus, Transaction } from "@/lib/data/types";
import { createClient } from "@/lib/supabase/server";

/**
 * Money, read from the database.
 *
 * The host earnings screens were the last of the dashboard still on fixtures,
 * so a host saw a payout schedule, a transaction history and an earnings
 * chart describing a fictional person. Everywhere else that is merely wrong;
 * here it is wrong about somebody's income.
 *
 * No query takes a hostId. Accepting one would invite a caller to ask about
 * somebody else and rely on RLS to refuse — and a query that is only safe
 * because of a policy elsewhere is one waiting to be reused somewhere unsafe.
 * These read as the signed-in host, or they read nothing.
 */

const PAYOUT_SELECT = `
  id, reference, host_id, status, amount_minor, currency,
  period_start, period_end, scheduled_for, paid_at, hold_reason,
  payout_accounts ( bank_name, account_last4 ),
  payout_items ( booking_id )
`;

type PayoutRow = {
  id: string;
  reference: string;
  host_id: string;
  status: string;
  amount_minor: number;
  currency: string;
  period_start: string;
  period_end: string;
  scheduled_for: string;
  paid_at: string | null;
  hold_reason: string | null;
  payout_accounts: { bank_name: string | null; account_last4: string | null } | null;
  payout_items: { booking_id: string }[] | null;
};

function toPayout(row: PayoutRow): Payout {
  return {
    id: row.id,
    reference: row.reference,
    hostId: row.host_id,
    status: row.status as PayoutStatus,
    amountMinor: Number(row.amount_minor),
    currency: row.currency as CurrencyCode,
    bookingIds: (row.payout_items ?? []).map((item) => item.booking_id),
    periodStart: row.period_start,
    periodEnd: row.period_end,
    scheduledFor: row.scheduled_for,
    paidAt: row.paid_at ?? undefined,
    /**
     * Bank details come from the joined account, not from the payout row.
     *
     * A payout records an amount and a schedule; which account it lands in is
     * the account's business. Copying it onto the payout would mean a host who
     * changed banks sees the new one against payouts that went to the old.
     */
    bankName: row.payout_accounts?.bank_name ?? "Not set",
    accountLast4: row.payout_accounts?.account_last4 ?? "----",
    holdReason: row.hold_reason ?? undefined,
  };
}

/** This host's payouts, newest first. */
export const getMyPayouts = cache(async (): Promise<Payout[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("payouts")
    .select(PAYOUT_SELECT)
    .order("scheduled_for", { ascending: false });

  if (error) throw new Error(`getMyPayouts: ${error.message}`);
  return (data ?? []).map((row) => toPayout(row as unknown as PayoutRow));
});

/**
 * The ledger entries behind this host's money.
 *
 * Read from the double-entry ledger rather than recomputed from bookings: the
 * ledger is the book of record, and a second calculation of the same figures
 * is a second answer waiting to disagree with the first.
 */
export const getMyTransactions = cache(async (): Promise<Transaction[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("ledger_entries")
    .select(
      "id, created_at, direction, amount_minor, currency, booking_id, payout_id, description",
    )
    /**
     * OLDEST first, despite the screen showing newest first.
     *
     * Transaction carries a running balance, which the ledger does not store —
     * a stored balance is a denormalised total that drifts the moment any
     * entry is corrected. It has to be accumulated, and accumulating only
     * works forwards in time. The list is reversed at the end.
     */
    .order("created_at", { ascending: true })
    .limit(500);

  if (error) throw new Error(`getMyTransactions: ${error.message}`);

  let balance = 0;

  const entries = (data ?? []).map((row) => {
    const amount = Number(row.amount_minor ?? 0);
    // Credits add, debits subtract. The ledger stores magnitude and
    // direction separately so both sides of an entry are positive.
    balance += row.direction === "debit" ? -amount : amount;
    return { row, amount, balance };
  });

  return entries.reverse().map(({ row, amount, balance: balanceAfterMinor }) => ({
    // ledger_entries.id is a bigint — the ledger is append-only and ordered,
    // so a sequence is right there and wrong as a UI key until stringified.
    id: String(row.id),
    /**
     * Left empty deliberately.
     *
     * Every row RLS returns already belongs to this host, so repeating their
     * id on each one adds nothing — and filling it would mean reading the
     * session here purely to satisfy a field no screen uses.
     */
    hostId: "",
    bookingId: (row.booking_id ?? undefined) as string | undefined,
    payoutId: (row.payout_id ?? undefined) as string | undefined,
    /**
     * Derived from what the entry is attached to.
     *
     * The ledger does not carry a user-facing category — it carries accounts
     * and directions, which is the right shape for balancing and the wrong
     * one for a statement. This is a presentation concern, so it is decided
     * here rather than denormalised into the ledger.
     */
    type: row.payout_id
      ? ("payout" as const)
      : row.booking_id
        ? ("booking_revenue" as const)
        : ("adjustment" as const),
    description: (row.description ?? "") as string,
    amountMinor: amount,
    currency: (row.currency ?? "NGN") as CurrencyCode,
    direction: (row.direction ?? "credit") as "credit" | "debit",
    balanceAfterMinor,
    createdAt: row.created_at as string,
  }));
});

export type HostEarningsSummary = {
  currency: CurrencyCode;
  grossMinor: number;
  commissionMinor: number;
  netMinor: number;
  paidOutMinor: number;
  pendingPayoutMinor: number;
  onHoldMinor: number;
  refundedMinor: number;
  bookingCount: number;
  averageBookingMinor: number;
};

/**
 * What this host has earned, and what is still coming.
 *
 * Matches the fixture's shape exactly so the screens need no changes — the
 * figures stop being fictional, the layout does not move.
 */
export const getMyEarnings = cache(async (): Promise<HostEarningsSummary> => {
  const supabase = await createClient();

  const [{ data: bookingRows, error: bookingError }, payouts] = await Promise.all([
    supabase
      .from("bookings")
      .select("host_payout_minor, platform_revenue_minor, refund_minor, listing_currency, status")
      .in("status", ["confirmed", "in_stay", "completed", "no_show"]),
    getMyPayouts(),
  ]);

  if (bookingError) throw new Error(`getMyEarnings: ${bookingError.message}`);

  const rows = bookingRows ?? [];
  const total = (pick: (row: (typeof rows)[number]) => number) =>
    rows.reduce((sum, row) => sum + pick(row), 0);

  const netMinor = total((row) => Number(row.host_payout_minor ?? 0));
  const commissionMinor = total((row) => Number(row.platform_revenue_minor ?? 0));

  const byStatus = (statuses: PayoutStatus[]) =>
    payouts
      .filter((payout) => statuses.includes(payout.status))
      .reduce((sum, payout) => sum + payout.amountMinor, 0);

  return {
    currency: (rows[0]?.listing_currency ?? "NGN") as CurrencyCode,
    grossMinor: netMinor + commissionMinor,
    commissionMinor,
    netMinor,
    paidOutMinor: byStatus(["paid"]),
    pendingPayoutMinor: byStatus(["scheduled", "processing"]),
    onHoldMinor: byStatus(["on_hold"]),
    refundedMinor: total((row) => Number(row.refund_minor ?? 0)),
    bookingCount: rows.length,
    averageBookingMinor: rows.length ? Math.round(netMinor / rows.length) : 0,
  };
});

/**
 * Twelve months of net earnings, for the revenue chart.
 *
 * Grouped here rather than in SQL because the series must include months with
 * NO bookings — a chart that silently omits an empty month draws a line from
 * March to May and makes a quiet quarter look like a busy one.
 *
 * `now` is injected so the caller can pin it. The fixture hardcoded November
 * 2026 to line up with its seed data, which meant the chart froze on that
 * month and every host saw the same twelve bars forever.
 */
export const getMyMonthlyEarnings = cache(
  async (
    months = 12,
  ): Promise<{ month: string; label: string; netMinor: number; bookings: number }[]> => {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("bookings")
      .select("check_in, host_payout_minor, status")
      .in("status", ["confirmed", "in_stay", "completed", "no_show"]);

    if (error) throw new Error(`getMyMonthlyEarnings: ${error.message}`);

    const rows = data ?? [];
    const now = new Date();
    const series: { month: string; label: string; netMinor: number; bookings: number }[] = [];

    for (let offset = months - 1; offset >= 0; offset--) {
      const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      const inMonth = rows.filter((row) => String(row.check_in ?? "").startsWith(key));

      series.push({
        month: key,
        label: date.toLocaleDateString("en-GB", { month: "short" }),
        netMinor: inMonth.reduce((sum, row) => sum + Number(row.host_payout_minor ?? 0), 0),
        bookings: inMonth.length,
      });
    }

    return series;
  },
);

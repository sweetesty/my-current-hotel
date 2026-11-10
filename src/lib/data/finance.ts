import { bookings, bookingsById } from "./bookings";
import { propertiesById } from "./properties";
import type { AuditEntry, Dispute, Payout, Transaction } from "./types";
import type { CurrencyCode } from "@/lib/format";

/**
 * Money records.
 *
 * Every figure here is derived from the booking ledger rather than typed in, so
 * host earnings, platform commission and payout totals always reconcile with
 * what the pricing engine produced.
 */

/* ------------------------------------------------------------------ payouts */

type PayoutSeed = {
  id: string;
  reference: string;
  hostId: string;
  bookingIds: string[];
  status: Payout["status"];
  periodStart: string;
  periodEnd: string;
  scheduledFor: string;
  paidAt?: string;
  bankName: string;
  accountLast4: string;
  holdReason?: string;
  failureMessage?: string;
};

const payoutSeeds: PayoutSeed[] = [
  {
    id: "pyt_001", reference: "PO-2026-10-TB-004", hostId: "usr_host_tunde",
    bookingIds: ["bkg_014", "bkg_015"], status: "paid",
    periodStart: "2026-10-01", periodEnd: "2026-10-31", scheduledFor: "2026-10-31T09:00:00Z",
    paidAt: "2026-10-31T09:42:00Z", bankName: "GTBank", accountLast4: "4417",
  },
  {
    id: "pyt_002", reference: "PO-2026-11-TB-001", hostId: "usr_host_tunde",
    bookingIds: ["bkg_010"], status: "scheduled",
    periodStart: "2026-11-01", periodEnd: "2026-11-30", scheduledFor: "2026-11-04T09:00:00Z",
    bankName: "GTBank", accountLast4: "4417",
  },
  {
    id: "pyt_003", reference: "PO-2026-11-TB-002", hostId: "usr_host_tunde",
    bookingIds: ["bkg_013"], status: "processing",
    periodStart: "2026-11-01", periodEnd: "2026-11-30", scheduledFor: "2026-11-05T09:00:00Z",
    bankName: "GTBank", accountLast4: "4417",
  },
  {
    id: "pyt_004", reference: "PO-2026-09-TB-003", hostId: "usr_host_tunde",
    bookingIds: ["bkg_018"], status: "reversed",
    periodStart: "2026-09-01", periodEnd: "2026-09-30", scheduledFor: "2026-10-03T09:00:00Z",
    bankName: "GTBank", accountLast4: "4417",
    failureMessage: "Host cancelled the reservation after payout was scheduled — amount reversed and the guest refunded in full.",
  },
  {
    id: "pyt_005", reference: "PO-2026-11-CE-001", hostId: "usr_host_chidinma",
    bookingIds: ["bkg_020", "bkg_026"], status: "on_hold",
    periodStart: "2026-11-01", periodEnd: "2026-11-30", scheduledFor: "2026-11-07T09:00:00Z",
    bankName: "Zenith Bank", accountLast4: "9023",
    holdReason: "An open damage claim on MCH-9B4-2WX6 is being reviewed. The remainder releases once it closes.",
  },
  {
    id: "pyt_006", reference: "PO-2026-10-ZY-002", hostId: "usr_host_zainab",
    bookingIds: ["bkg_027"], status: "paid",
    periodStart: "2026-09-01", periodEnd: "2026-09-30", scheduledFor: "2026-10-01T09:00:00Z",
    paidAt: "2026-10-01T10:05:00Z", bankName: "Access Bank", accountLast4: "7781",
  },
];

export const payouts: Payout[] = payoutSeeds.map((s) => {
  const items = s.bookingIds.map((id) => bookingsById[id]!);
  const currency = (items[0]?.currency ?? "NGN") as CurrencyCode;
  const amountMinor = items.reduce((sum, b) => sum + b.hostPayoutMinor, 0);

  return {
    id: s.id,
    reference: s.reference,
    hostId: s.hostId,
    status: s.status,
    amountMinor,
    currency,
    bookingIds: s.bookingIds,
    periodStart: s.periodStart,
    periodEnd: s.periodEnd,
    scheduledFor: s.scheduledFor,
    paidAt: s.paidAt,
    bankName: s.bankName,
    accountLast4: s.accountLast4,
    holdReason: s.holdReason,
    failureMessage: s.failureMessage,
  };
});

export function payoutsForHost(hostId: string) {
  return payouts
    .filter((p) => p.hostId === hostId)
    .sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor));
}

/* ------------------------------------------------------------ transactions */

/**
 * A running statement built from bookings and payouts, newest last so the
 * balance column accumulates correctly, then reversed for display.
 */
export function transactionsForHost(hostId: string): Transaction[] {
  const hostBookings = bookings
    .filter((b) => b.hostId === hostId && ["confirmed", "in_stay", "completed", "no_show"].includes(b.status))
    .sort((a, b) => (a.confirmedAt ?? a.createdAt).localeCompare(b.confirmedAt ?? b.createdAt));

  const rows: Omit<Transaction, "balanceAfterMinor">[] = [];

  for (const b of hostBookings) {
    const property = propertiesById[b.propertyId]!;
    const when = b.confirmedAt ?? b.createdAt;
    const commission = b.breakdown.platformRevenueMinor;
    const gross = b.hostPayoutMinor + commission;

    rows.push({
      id: `txn_${b.id}_rev`,
      hostId,
      bookingId: b.id,
      type: "booking_revenue",
      description: `${property.title} · ${b.ref}`,
      amountMinor: gross,
      currency: b.currency,
      direction: "credit",
      createdAt: when,
    });

    rows.push({
      id: `txn_${b.id}_com`,
      hostId,
      bookingId: b.id,
      type: "commission",
      description: `Platform commission · ${b.ref}`,
      amountMinor: commission,
      currency: b.currency,
      direction: "debit",
      createdAt: when,
    });
  }

  for (const p of payouts.filter((p) => p.hostId === hostId && p.paidAt)) {
    rows.push({
      id: `txn_${p.id}`,
      hostId,
      payoutId: p.id,
      type: "payout",
      description: `Payout to ${p.bankName} ••••${p.accountLast4} · ${p.reference}`,
      amountMinor: p.amountMinor,
      currency: p.currency,
      direction: "debit",
      createdAt: p.paidAt!,
    });
  }

  for (const b of bookings.filter((b) => b.hostId === hostId && b.refundMinor)) {
    rows.push({
      id: `txn_${b.id}_ref`,
      hostId,
      bookingId: b.id,
      type: "refund",
      description: `Refund to guest · ${b.ref}`,
      amountMinor: b.hostPayoutMinor,
      currency: b.currency,
      direction: "debit",
      createdAt: b.cancelledAt ?? b.createdAt,
    });
  }

  rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  let balance = 0;
  const withBalance: Transaction[] = rows.map((r) => {
    balance += r.direction === "credit" ? r.amountMinor : -r.amountMinor;
    return { ...r, balanceAfterMinor: balance };
  });

  return withBalance.reverse();
}

/* --------------------------------------------------------- host summaries */

export type HostEarnings = {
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

export function earningsForHost(hostId: string, from?: string, to?: string): HostEarnings {
  const relevant = bookings.filter((b) => {
    if (b.hostId !== hostId) return false;
    if (!["confirmed", "in_stay", "completed", "no_show"].includes(b.status)) return false;
    if (from && b.checkIn < from) return false;
    if (to && b.checkIn > to) return false;
    return true;
  });

  const grossMinor = relevant.reduce(
    (s, b) => s + b.hostPayoutMinor + b.breakdown.platformRevenueMinor,
    0,
  );
  const commissionMinor = relevant.reduce((s, b) => s + b.breakdown.platformRevenueMinor, 0);
  const netMinor = relevant.reduce((s, b) => s + b.hostPayoutMinor, 0);

  const hostPayouts = payoutsForHost(hostId);
  const paidOutMinor = hostPayouts.filter((p) => p.status === "paid").reduce((s, p) => s + p.amountMinor, 0);
  const pendingPayoutMinor = hostPayouts
    .filter((p) => p.status === "scheduled" || p.status === "processing")
    .reduce((s, p) => s + p.amountMinor, 0);
  const onHoldMinor = hostPayouts.filter((p) => p.status === "on_hold").reduce((s, p) => s + p.amountMinor, 0);

  const refundedMinor = bookings
    .filter((b) => b.hostId === hostId && b.refundMinor)
    .reduce((s, b) => s + (b.refundMinor ?? 0), 0);

  return {
    currency: (relevant[0]?.currency ?? "NGN") as CurrencyCode,
    grossMinor,
    commissionMinor,
    netMinor,
    paidOutMinor,
    pendingPayoutMinor,
    onHoldMinor,
    refundedMinor,
    bookingCount: relevant.length,
    averageBookingMinor: relevant.length ? Math.round(netMinor / relevant.length) : 0,
  };
}

/** Twelve months of net earnings for the host revenue chart. */
export function monthlyEarnings(hostId: string, months = 12) {
  const now = new Date(2026, 10, 1); // November 2026, aligned to the sample data
  const series: { month: string; label: string; netMinor: number; bookings: number }[] = [];

  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

    const inMonth = bookings.filter(
      (b) =>
        b.hostId === hostId &&
        ["confirmed", "in_stay", "completed", "no_show"].includes(b.status) &&
        b.checkIn.startsWith(key),
    );

    series.push({
      month: key,
      label: d.toLocaleDateString("en-GB", { month: "short" }),
      netMinor: inMonth.reduce((s, b) => s + b.hostPayoutMinor, 0),
      bookings: inMonth.length,
    });
  }

  return series;
}

/* ------------------------------------------------------------- platform */

export function platformSummary() {
  const live = bookings.filter((b) =>
    ["confirmed", "in_stay", "completed", "no_show"].includes(b.status),
  );

  return {
    gmvMinor: live.reduce((s, b) => s + b.totalMinor, 0),
    revenueMinor: live.reduce((s, b) => s + b.platformRevenueMinor, 0),
    hostLiabilityMinor: payouts
      .filter((p) => p.status !== "paid" && p.status !== "reversed")
      .reduce((s, p) => s + p.amountMinor, 0),
    refundedMinor: bookings.reduce((s, b) => s + (b.refundMinor ?? 0), 0),
    bookingCount: live.length,
    cancellationRate:
      bookings.filter((b) => b.status.startsWith("cancelled")).length / bookings.length,
    averageBookingMinor: live.length
      ? Math.round(live.reduce((s, b) => s + b.totalMinor, 0) / live.length)
      : 0,
  };
}

/* ------------------------------------------------------------- disputes */

export const disputes: Dispute[] = [
  {
    id: "dsp_001",
    reference: "DSP-4471",
    bookingId: "bkg_026",
    openedBy: "usr_host_chidinma",
    against: "usr_guest_ibrahim",
    category: "damage",
    status: "under_review",
    claimMinor: 18_000_000,
    currency: "NGN",
    summary:
      "Guest did not arrive but the suite was held and prepared. Host is claiming one night plus the servicing cost. Guest disputes, saying they cancelled by phone.",
    evidenceCount: 4,
    assignedAdminId: "usr_admin_emeka",
    openedAt: "2026-10-21T11:00:00Z",
    slaDueAt: "2026-11-04T11:00:00Z",
  },
  {
    id: "dsp_002",
    reference: "DSP-4468",
    bookingId: "bkg_027",
    openedBy: "usr_guest_grace",
    against: "usr_host_zainab",
    category: "misrepresentation",
    status: "resolved_guest",
    claimMinor: 7_800_000,
    currency: "NGN",
    summary:
      "Listing stated the inverter covered air conditioning; it did not. Water pump also failed mid-stay.",
    evidenceCount: 6,
    assignedAdminId: "usr_admin_emeka",
    openedAt: "2026-09-20T09:30:00Z",
    slaDueAt: "2026-10-04T09:30:00Z",
    resolvedAt: "2026-09-22T14:00:00Z",
    resolution:
      "Host accepted the claim and refunded one night before we ruled. Listing copy corrected. No penalty applied — the host self-reported and acted within hours.",
    resolvedMinor: 7_800_000,
  },
  {
    id: "dsp_003",
    reference: "DSP-4455",
    bookingId: "bkg_018",
    openedBy: "usr_guest_ibrahim",
    against: "usr_host_tunde",
    category: "no_access",
    status: "closed",
    claimMinor: 0,
    currency: "NGN",
    summary:
      "Host cancelled eight days before arrival due to a burst pipe. Guest was refunded in full automatically; claim closed with no further action.",
    evidenceCount: 2,
    assignedAdminId: "usr_admin_emeka",
    openedAt: "2026-09-20T16:00:00Z",
    slaDueAt: "2026-10-04T16:00:00Z",
    resolvedAt: "2026-09-21T09:00:00Z",
    resolution: "Full refund already issued at cancellation. Host penalty waived — documented maintenance emergency.",
    resolvedMinor: 0,
  },
];

export function disputesForBooking(bookingId: string) {
  return disputes.filter((d) => d.bookingId === bookingId);
}

/* ----------------------------------------------------------- audit log */

export const auditLog: AuditEntry[] = [
  {
    id: "aud_001", actorId: "usr_admin_emeka", actorRole: "admin_super",
    action: "listing.changes_requested", entityType: "property", entityId: "prp_nairobi_studio",
    summary: "Requested changes on “Kilimani studio with city view” — photo quality, missing bathroom photo.",
    ip: "102.89.14.2", createdAt: "2026-10-23T11:30:00Z",
  },
  {
    id: "aud_002", actorId: "usr_admin_emeka", actorRole: "admin_super",
    action: "payout.held", entityType: "payout", entityId: "pyt_005",
    summary: "Held payout PO-2026-11-CE-001 pending damage claim DSP-4471.",
    ip: "102.89.14.2", createdAt: "2026-10-21T11:15:00Z",
  },
  {
    id: "aud_003", actorId: "usr_admin_emeka", actorRole: "admin_super",
    action: "user.suspended", entityType: "user", entityId: "usr_guest_ibrahim",
    summary: "Suspended account after a failed identity check and a second no-show.",
    ip: "102.89.14.2", createdAt: "2026-10-20T15:40:00Z",
  },
  {
    id: "aud_004", actorId: "usr_admin_emeka", actorRole: "admin_super",
    action: "dispute.resolved", entityType: "dispute", entityId: "dsp_002",
    summary: "Resolved DSP-4468 in the guest's favour. ₦78,000 refunded, listing copy corrected.",
    ip: "102.89.14.2", createdAt: "2026-09-22T14:00:00Z",
  },
  {
    id: "aud_005", actorId: "usr_admin_emeka", actorRole: "admin_super",
    action: "refund.issued", entityType: "booking", entityId: "bkg_018",
    summary: "Issued a full refund on MCH-2L9-6FC5 following a host cancellation.",
    ip: "102.89.14.2", createdAt: "2026-09-20T15:45:00Z",
  },
  {
    id: "aud_006", actorId: "usr_admin_emeka", actorRole: "admin_super",
    action: "listing.published", entityType: "property", entityId: "prp_accra_guesthouse",
    summary: "Approved and published “East Legon guesthouse, Accra”.",
    ip: "102.89.14.2", createdAt: "2026-08-28T10:00:00Z",
  },
  {
    id: "aud_007", actorId: "usr_admin_emeka", actorRole: "admin_super",
    action: "config.commission_updated", entityType: "config", entityId: "fees.default",
    summary: "Changed default host commission from 15% to 12% for new Nigerian listings.",
    ip: "102.89.14.2", createdAt: "2026-08-01T09:00:00Z",
  },
];

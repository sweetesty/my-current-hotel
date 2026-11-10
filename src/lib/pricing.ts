import { CANCELLATION_POLICIES } from "@/lib/data/taxonomy";
import type {
  CancellationTier,
  PriceBreakdown,
  PriceLine,
  Property,
  Unit,
} from "@/lib/data/types";
import { formatMoney, nightsBetween, parseDate, toISODate } from "@/lib/format";

/**
 * Pricing engine.
 *
 * SECURITY NOTE: this module is the single place a price is ever computed. In
 * production it runs server-side only, reading rates from the database — the
 * client sends dates and guest counts, never amounts. A quote is snapshotted
 * onto the booking row at confirm time so a later rate change cannot alter an
 * existing reservation.
 *
 * All arithmetic is integer minor units.
 */

/* ------------------------------------------------------------ platform fees */

export const PLATFORM = {
  /** Charged to the guest on top of the accommodation total. */
  guestServiceFeeBps: 700,
  /** Deducted from the host's share. Overridable per property. */
  defaultHostCommissionBps: 1200,
  /** Length-of-stay discounts, longest qualifying rule wins. */
  stayDiscounts: [
    { minNights: 28, bps: 1800, label: "Monthly stay discount" },
    { minNights: 7, bps: 800, label: "Weekly stay discount" },
  ],
  /** How long an unpaid hold survives before the inventory is released. */
  holdMinutes: 15,
} as const;

/* ------------------------------------------------------------------- taxes */

type TaxRule =
  | { key: string; label: string; kind: "percent"; bps: number; base: "accommodation" }
  | { key: string; label: string; kind: "per_person_night"; amountMajor: number };

/** Indicative rates for the demo. Real rates come from the `taxes` table. */
const TAX_RULES: Record<string, TaxRule[]> = {
  NG: [
    { key: "vat", label: "VAT (7.5%)", kind: "percent", bps: 750, base: "accommodation" },
    { key: "consumption", label: "State consumption tax (5%)", kind: "percent", bps: 500, base: "accommodation" },
  ],
  ZA: [{ key: "vat", label: "VAT (15%)", kind: "percent", bps: 1500, base: "accommodation" }],
  GH: [{ key: "vat", label: "VAT & levies (15%)", kind: "percent", bps: 1500, base: "accommodation" }],
  KE: [{ key: "vat", label: "VAT (16%)", kind: "percent", bps: 1600, base: "accommodation" }],
  TZ: [{ key: "vat", label: "VAT (18%)", kind: "percent", bps: 1800, base: "accommodation" }],
  MA: [{ key: "tourist", label: "Tourist tax", kind: "per_person_night", amountMajor: 3 }],
  PT: [{ key: "city", label: "City tax", kind: "per_person_night", amountMajor: 2 }],
};

/* ------------------------------------------------------------ rate helpers */

/** Friday and Saturday nights price at the weekend rate where one is set. */
function isWeekendNight(date: Date) {
  const day = date.getDay();
  return day === 5 || day === 6;
}

export function nightlyRateFor(unit: Unit, date: Date) {
  if (unit.weekendNightlyMinor && isWeekendNight(date)) return unit.weekendNightlyMinor;
  return unit.baseNightlyMinor;
}

export type NightRate = { date: string; amountMinor: number; isWeekend: boolean };

export function nightlyRates(unit: Unit, checkIn: string, checkOut: string): NightRate[] {
  const nights = nightsBetween(checkIn, checkOut);
  const start = parseDate(checkIn);
  return Array.from({ length: nights }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return { date: toISODate(d), amountMinor: nightlyRateFor(unit, d), isWeekend: isWeekendNight(d) };
  });
}

/* ------------------------------------------------------------------ quote */

export type QuoteInput = {
  property: Property;
  unit: Unit;
  checkIn: string;
  checkOut: string;
  adults: number;
  children?: number;
  rooms?: number;
};

export function quote(input: QuoteInput): PriceBreakdown {
  const { property, unit, checkIn, checkOut } = input;
  const rooms = Math.max(1, input.rooms ?? 1);
  const adults = input.adults;
  const children = input.children ?? 0;
  const guests = adults + children;

  const rates = nightlyRates(unit, checkIn, checkOut);
  const nights = rates.length;
  const currency = property.currency;

  const lines: PriceLine[] = [];

  /* --- accommodation ------------------------------------------------- */
  const roomSubtotal = rates.reduce((sum, r) => sum + r.amountMinor, 0) * rooms;
  const nightlyAvgMinor = nights > 0 ? Math.round(roomSubtotal / (nights * rooms)) : 0;

  lines.push({
    key: "accommodation",
    label: `${formatMoney(nightlyAvgMinor, currency)} × ${nights} ${nights === 1 ? "night" : "nights"}${
      rooms > 1 ? ` × ${rooms} rooms` : ""
    }`,
    detail: rates.some((r) => r.isWeekend) ? "Includes weekend rates" : undefined,
    amountMinor: roomSubtotal,
    kind: "charge",
  });

  /* --- length-of-stay discount --------------------------------------- */
  let discountsMinor = 0;
  const discountRule = PLATFORM.stayDiscounts.find((d) => nights >= d.minNights);
  if (discountRule) {
    const amount = Math.round((roomSubtotal * discountRule.bps) / 10_000);
    discountsMinor += amount;
    lines.push({
      key: "stay_discount",
      label: discountRule.label,
      detail: `${discountRule.bps / 100}% off ${nights} nights`,
      amountMinor: -amount,
      kind: "discount",
    });
  }

  /* --- extra guests --------------------------------------------------- */
  let extraGuestMinor = 0;
  if (unit.extraGuestFeeMinor && unit.extraGuestAfter && guests > unit.extraGuestAfter) {
    const extra = guests - unit.extraGuestAfter;
    extraGuestMinor = unit.extraGuestFeeMinor * extra * nights;
    lines.push({
      key: "extra_guest",
      label: `Extra guest fee`,
      detail: `${extra} guest${extra > 1 ? "s" : ""} over ${unit.extraGuestAfter} × ${nights} nights`,
      amountMinor: extraGuestMinor,
      kind: "charge",
    });
  }

  /* --- cleaning -------------------------------------------------------- */
  const cleaningMinor = unit.cleaningFeeMinor * rooms;
  if (cleaningMinor > 0) {
    lines.push({
      key: "cleaning",
      label: "Cleaning fee",
      detail: "One-off, charged per stay",
      amountMinor: cleaningMinor,
      kind: "fee",
    });
  }

  /** What the host is selling, before platform fees and tax. */
  const accommodationMinor = roomSubtotal - discountsMinor + extraGuestMinor + cleaningMinor;

  /* --- platform service fee -------------------------------------------- */
  const serviceFeeMinor = Math.round((accommodationMinor * PLATFORM.guestServiceFeeBps) / 10_000);
  lines.push({
    key: "service_fee",
    label: "Service fee",
    detail: "Covers secure payment, support and our booking guarantee",
    amountMinor: serviceFeeMinor,
    kind: "fee",
  });

  /* --- taxes ------------------------------------------------------------ */
  let taxesMinor = 0;
  for (const rule of TAX_RULES[property.countryCode] ?? []) {
    const amount =
      rule.kind === "percent"
        ? Math.round((accommodationMinor * rule.bps) / 10_000)
        : Math.round(rule.amountMajor * 100 * guests * nights);
    if (amount <= 0) continue;
    taxesMinor += amount;
    lines.push({
      key: `tax_${rule.key}`,
      label: rule.label,
      detail:
        rule.kind === "per_person_night"
          ? `${guests} guest${guests > 1 ? "s" : ""} × ${nights} night${nights > 1 ? "s" : ""}`
          : undefined,
      amountMinor: amount,
      kind: "tax",
    });
  }

  const totalMinor = accommodationMinor + serviceFeeMinor + taxesMinor;

  /* --- the split -------------------------------------------------------- */
  const commissionBps = property.commissionRateBps || PLATFORM.defaultHostCommissionBps;
  const commissionMinor = Math.round((accommodationMinor * commissionBps) / 10_000);
  const hostPayoutMinor = accommodationMinor - commissionMinor;
  const platformRevenueMinor = commissionMinor + serviceFeeMinor;

  lines.push({ key: "total", label: "Total", amountMinor: totalMinor, kind: "total" });

  return {
    currency,
    nights,
    nightlyAvgMinor,
    lines,
    subtotalMinor: roomSubtotal,
    discountsMinor,
    feesMinor: cleaningMinor + serviceFeeMinor + extraGuestMinor,
    taxesMinor,
    totalMinor,
    hostPayoutMinor,
    platformRevenueMinor,
  };
}

/** Cheapest nightly rate across a property's active units — used in search results. */
export function fromPriceMinor(property: Property) {
  return Math.min(...property.units.filter((u) => u.isActive).map((u) => u.baseNightlyMinor));
}

/* ------------------------------------------------------- cancellation maths */

export type RefundPreview = {
  refundMinor: number;
  refundPct: number;
  /** Non-refundable portion, for the "you would lose X" line. */
  forfeitMinor: number;
  label: string;
  nextTierAt?: { refundPct: number; cutoff: string };
};

/**
 * What a guest gets back if they cancel now.
 * Service fees are refunded only on a 100% refund — stated plainly in the UI.
 */
export function refundPreview(
  breakdown: PriceBreakdown,
  tier: CancellationTier,
  checkIn: string,
  now = new Date(),
): RefundPreview {
  const policy = CANCELLATION_POLICIES[tier];
  const hoursUntil = (parseDate(checkIn).getTime() - now.getTime()) / 3_600_000;

  const applicable =
    policy.rules.find((r) => hoursUntil >= r.cutoffHoursBefore) ??
    policy.rules[policy.rules.length - 1]!;

  const serviceFee = breakdown.lines.find((l) => l.key === "service_fee")?.amountMinor ?? 0;
  const refundable =
    applicable.refundPct === 100 ? breakdown.totalMinor : breakdown.totalMinor - serviceFee;

  const refundMinor = Math.round((refundable * applicable.refundPct) / 100);

  const better = policy.rules
    .filter((r) => r.refundPct > applicable.refundPct && r.cutoffHoursBefore > hoursUntil)
    .sort((a, b) => a.cutoffHoursBefore - b.cutoffHoursBefore)[0];

  return {
    refundMinor,
    refundPct: applicable.refundPct,
    forfeitMinor: breakdown.totalMinor - refundMinor,
    label:
      applicable.refundPct === 100
        ? "Full refund"
        : applicable.refundPct === 0
          ? "No refund"
          : `${applicable.refundPct}% refund`,
    nextTierAt: better
      ? {
          refundPct: better.refundPct,
          cutoff: `${Math.round(better.cutoffHoursBefore / 24)} days before check-in`,
        }
      : undefined,
  };
}

/** "Free cancellation until 14 Dec" — the single most conversion-relevant line in search results. */
export function freeCancellationUntil(tier: CancellationTier, checkIn: string): string | null {
  const rule = CANCELLATION_POLICIES[tier].rules.find((r) => r.refundPct === 100);
  if (!rule) return null;
  const d = parseDate(checkIn);
  d.setHours(d.getHours() - rule.cutoffHoursBefore);
  return toISODate(d);
}

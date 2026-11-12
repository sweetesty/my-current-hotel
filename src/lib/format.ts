/**
 * Formatting helpers.
 *
 * Money is always handled in MINOR UNITS (kobo, cents) as integers. No float
 * arithmetic touches a price anywhere in this codebase — 0.1 + 0.2 problems in
 * a booking total are not recoverable once they reach a ledger.
 */

export type CurrencyCode = "NGN" | "USD" | "EUR" | "GBP" | "ZAR" | "KES" | "GHS" | "AED" | "JPY";

type CurrencyMeta = { symbol: string; minorUnit: number; name: string; locale: string };

export const CURRENCIES: Record<CurrencyCode, CurrencyMeta> = {
  NGN: { symbol: "₦", minorUnit: 2, name: "Nigerian Naira", locale: "en-NG" },
  USD: { symbol: "$", minorUnit: 2, name: "US Dollar", locale: "en-US" },
  EUR: { symbol: "€", minorUnit: 2, name: "Euro", locale: "de-DE" },
  GBP: { symbol: "£", minorUnit: 2, name: "British Pound", locale: "en-GB" },
  ZAR: { symbol: "R", minorUnit: 2, name: "South African Rand", locale: "en-ZA" },
  KES: { symbol: "KSh", minorUnit: 2, name: "Kenyan Shilling", locale: "en-KE" },
  GHS: { symbol: "₵", minorUnit: 2, name: "Ghanaian Cedi", locale: "en-GH" },
  AED: { symbol: "د.إ", minorUnit: 2, name: "UAE Dirham", locale: "ar-AE" },
  JPY: { symbol: "¥", minorUnit: 0, name: "Japanese Yen", locale: "ja-JP" },
};

/** Indicative demo rates, expressed as units of the currency per 1 NGN. */
const FX_FROM_NGN: Record<CurrencyCode, number> = {
  NGN: 1,
  USD: 0.00065,
  EUR: 0.0006,
  GBP: 0.00051,
  ZAR: 0.0119,
  KES: 0.084,
  GHS: 0.0081,
  AED: 0.0024,
  JPY: 0.1,
};

export function convertMinor(amountMinor: number, from: CurrencyCode, to: CurrencyCode) {
  if (from === to) return amountMinor;
  const fromUnits = amountMinor / 10 ** CURRENCIES[from].minorUnit;
  const inNgn = fromUnits / FX_FROM_NGN[from];
  const outUnits = inNgn * FX_FROM_NGN[to];
  return Math.round(outUnits * 10 ** CURRENCIES[to].minorUnit);
}

/**
 * Format a minor-unit amount for display.
 * `compact` renders ₦1.2M style figures for dashboard tiles and chart axes.
 */
export function formatMoney(
  amountMinor: number,
  currency: CurrencyCode = "NGN",
  opts: { compact?: boolean; showDecimals?: boolean; locale?: string } = {},
) {
  const meta = CURRENCIES[currency];
  const value = amountMinor / 10 ** meta.minorUnit;
  const locale = opts.locale ?? meta.locale;

  if (opts.compact && Math.abs(value) >= 10_000) {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);
  }

  const showDecimals = opts.showDecimals ?? (meta.minorUnit > 0 && Math.abs(value) < 1000);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: showDecimals ? meta.minorUnit : 0,
    maximumFractionDigits: showDecimals ? meta.minorUnit : 0,
  }).format(value);
}

export function formatNumber(n: number, locale = "en-NG") {
  return new Intl.NumberFormat(locale).format(n);
}

export function formatPercent(fraction: number, locale = "en-NG", digits = 1) {
  return new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(fraction);
}

/* ------------------------------------------------------------------ dates */

/** Parse a 'YYYY-MM-DD' stay date as a LOCAL calendar date, not a UTC instant. */
/**
 * A date string as LOCAL midnight.
 *
 * Deliberately not `new Date(iso)`: for a bare `YYYY-MM-DD`, the spec says to
 * parse that as UTC, so a guest east of Greenwich sees check-in shift to the
 * previous day. Splitting the parts and constructing locally keeps a calendar
 * date meaning the same day everywhere.
 *
 * It must also accept a TIMESTAMP. This split on "-" and fed the remainder to
 * Number(), so `"2026-11-10 19:47:06.033155+00"` gave
 * `Number("10 19:47:06.033155+00")` → NaN → Invalid Date, and every caller
 * rendered an em dash. That is why the receipt was headed "Issued —" with the
 * booking's created_at sitting in the row the whole time. Only the date
 * portion is taken, which is what every caller here wants — these format
 * calendar days, never times.
 */
export function parseDate(iso: string) {
  const datePart = iso.trim().split(/[T\s]/)[0]!;
  const [y, m, d] = datePart.split("-").map(Number);

  // Guard the whole triple: a malformed string must produce an Invalid Date
  // for formatDate to catch, not a silently wrong one.
  if (!y || !m || !d || Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) {
    return new Date(NaN);
  }
  return new Date(y, m - 1, d);
}

export function toISODate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function nightsBetween(checkIn: string, checkOut: string) {
  const ms = parseDate(checkOut).getTime() - parseDate(checkIn).getTime();
  return Math.max(0, Math.round(ms / 86_400_000));
}

export function formatDate(
  iso: string | null | undefined,
  locale = "en-NG",
  style: "short" | "medium" | "long" = "medium",
) {
  /**
   * A missing or malformed date renders as an em dash instead of throwing.
   *
   * Intl.DateTimeFormat raises `RangeError: Invalid time value` on an invalid
   * Date, and because this is called from Server Components that error takes
   * down the whole page. Several sample rows are missing optional timestamps,
   * and real data will have gaps too — a formatter is the wrong place to
   * enforce that a field was populated.
   */
  if (!iso) return "—";

  const opts: Intl.DateTimeFormatOptions =
    style === "short"
      ? { day: "numeric", month: "short" }
      : style === "long"
        ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
        : { day: "numeric", month: "short", year: "numeric" };

  const parsed = parseDate(iso);
  if (Number.isNaN(parsed.getTime())) return "—";

  return new Intl.DateTimeFormat(locale, opts).format(parsed);
}

/** "12 – 16 Jun 2026" / "28 Jun – 3 Jul 2026" — collapses the shared month or year. */
export function formatDateRange(checkIn: string, checkOut: string, locale = "en-NG") {
  const a = parseDate(checkIn);
  const b = parseDate(checkOut);
  const sameYear = a.getFullYear() === b.getFullYear();
  const sameMonth = sameYear && a.getMonth() === b.getMonth();

  const left = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    ...(sameMonth ? {} : { month: "short" }),
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(a);

  const right = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(b);

  return `${left} – ${right}`;
}

export function formatRelativeTime(iso: string | null | undefined, locale = "en-NG") {
  // Same reasoning as formatDate: never throw out of a formatter.
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diffSeconds = Math.round((then - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3600],
    ["minute", 60],
  ];

  for (const [unit, seconds] of units) {
    if (Math.abs(diffSeconds) >= seconds) {
      return rtf.format(Math.round(diffSeconds / seconds), unit);
    }
  }
  return rtf.format(diffSeconds, "second");
}

export function formatRating(rating: number) {
  return rating.toFixed(1);
}

/** Booking.com-style verbal rating band, written in our own voice. */
export function ratingLabel(rating: number) {
  if (rating >= 4.8) return "Exceptional";
  if (rating >= 4.5) return "Excellent";
  if (rating >= 4.2) return "Very good";
  if (rating >= 3.8) return "Good";
  if (rating >= 3.0) return "Pleasant";
  return "Review score";
}

/**
 * A Postgres `time` value as people write it.
 *
 * The column comes back as "15:00:00", and the trip page printed it raw —
 * "From 15:00:00", "By 11:00:00" — which reads like machine output on a page
 * otherwise written in sentences. Seconds are never meaningful for a check-in
 * time.
 *
 * Returns the input unchanged if it is not the shape expected, rather than
 * mangling an unfamiliar value into something wrong.
 */
export function formatTimeOfDay(value: string | null | undefined): string {
  if (!value) return "";
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?/.exec(value.trim());
  if (!m) return value;
  return `${m[1]!.padStart(2, "0")}:${m[2]}`;
}

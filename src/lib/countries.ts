import type { CurrencyCode } from "@/lib/format";

/**
 * Countries a guest can say they are from, and the currency that implies.
 *
 * The profile showed a bare globe icon where the country should be, because
 * `profiles.country_code` is null on every account — Google does not supply
 * one and nothing ever asked.
 *
 * Two things this is deliberately NOT:
 *
 *  - It is not a search filter. Being in Nigeria must never restrict the
 *    listings you can see; browsing Zanzibar from Lagos is the normal case,
 *    not an edge case.
 *  - It is not a billing country. Paystack decides what it will charge in.
 *    This only sets which currency prices are DISPLAYED in, and the guest can
 *    override it.
 *
 * Nigeria-first ordering, then the rest alphabetically — this is a
 * Nigeria-first marketplace and the common answer should not need scrolling.
 */
export type Country = {
  code: string;
  name: string;
  /** Suggested display currency. Only a default; the guest can change it. */
  currency: CurrencyCode;
};

export const COUNTRIES: Country[] = [
  { code: "NG", name: "Nigeria", currency: "NGN" },
  { code: "AE", name: "United Arab Emirates", currency: "AED" },
  { code: "AT", name: "Austria", currency: "EUR" },
  { code: "AU", name: "Australia", currency: "USD" },
  { code: "BE", name: "Belgium", currency: "EUR" },
  { code: "BJ", name: "Benin", currency: "EUR" },
  { code: "CA", name: "Canada", currency: "USD" },
  { code: "CD", name: "DR Congo", currency: "USD" },
  { code: "CI", name: "Côte d'Ivoire", currency: "EUR" },
  { code: "CM", name: "Cameroon", currency: "EUR" },
  { code: "DE", name: "Germany", currency: "EUR" },
  { code: "EG", name: "Egypt", currency: "USD" },
  { code: "ES", name: "Spain", currency: "EUR" },
  { code: "ET", name: "Ethiopia", currency: "USD" },
  { code: "FR", name: "France", currency: "EUR" },
  { code: "GB", name: "United Kingdom", currency: "GBP" },
  { code: "GH", name: "Ghana", currency: "GHS" },
  { code: "IE", name: "Ireland", currency: "EUR" },
  { code: "IN", name: "India", currency: "USD" },
  { code: "IT", name: "Italy", currency: "EUR" },
  { code: "JP", name: "Japan", currency: "JPY" },
  { code: "KE", name: "Kenya", currency: "KES" },
  { code: "MA", name: "Morocco", currency: "EUR" },
  { code: "NL", name: "Netherlands", currency: "EUR" },
  { code: "PT", name: "Portugal", currency: "EUR" },
  { code: "RW", name: "Rwanda", currency: "USD" },
  { code: "SA", name: "Saudi Arabia", currency: "AED" },
  { code: "SN", name: "Senegal", currency: "EUR" },
  { code: "TZ", name: "Tanzania", currency: "USD" },
  { code: "UG", name: "Uganda", currency: "USD" },
  { code: "US", name: "United States", currency: "USD" },
  { code: "ZA", name: "South Africa", currency: "ZAR" },
];

const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

export function countryByCode(code: string | null | undefined): Country | undefined {
  return code ? BY_CODE.get(code.toUpperCase()) : undefined;
}

/** A country's name, or something honest when it has not been set. */
export function countryName(code: string | null | undefined): string {
  return countryByCode(code)?.name ?? "Not set";
}

/** The currency a country suggests. Falls back to NGN — this is Nigeria-first. */
export function currencyForCountry(code: string | null | undefined): CurrencyCode {
  return countryByCode(code)?.currency ?? "NGN";
}

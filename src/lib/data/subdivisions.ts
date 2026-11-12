/**
 * First-level subdivisions, for the host address form.
 *
 * City and state were free-text inputs, so the same place arrived as "Wuse
 * II", "wuse 2" and "Wuse-II" — and search, which matches on city, silently
 * treated them as three different places.
 *
 * NIGERIA IS COMPLETE AND VERIFIABLE: 36 states plus the Federal Capital
 * Territory. That is a fact, not a guess, which is why it can be a closed
 * dropdown.
 *
 * EVERY OTHER COUNTRY IS DELIBERATELY ABSENT. Listing a handful of provinces
 * I happen to know for Ghana or South Africa would produce a dropdown that
 * silently excludes the rest — a host whose region is missing cannot enter
 * their own address, which is far worse than typing it freely. Those fall
 * back to a text field with the regions we actually have as suggestions.
 *
 * The list orders the FCT first because Abuja is the second-largest market
 * here and nobody looks for it under "F".
 */

export const NIGERIAN_STATES = [
  "Federal Capital Territory",
  "Abia",
  "Adamawa",
  "Akwa Ibom",
  "Anambra",
  "Bauchi",
  "Bayelsa",
  "Benue",
  "Borno",
  "Cross River",
  "Delta",
  "Ebonyi",
  "Edo",
  "Ekiti",
  "Enugu",
  "Gombe",
  "Imo",
  "Jigawa",
  "Kaduna",
  "Kano",
  "Katsina",
  "Kebbi",
  "Kogi",
  "Kwara",
  "Lagos",
  "Nasarawa",
  "Niger",
  "Ogun",
  "Ondo",
  "Osun",
  "Oyo",
  "Plateau",
  "Rivers",
  "Sokoto",
  "Taraba",
  "Yobe",
  "Zamfara",
] as const;

/** Countries whose subdivisions we can offer as a closed list. */
const SUBDIVISIONS: Record<string, readonly string[]> = {
  NG: NIGERIAN_STATES,
};

/**
 * The states to offer, or null when we do not have a complete list.
 *
 * Null is meaningful: the caller must fall back to a free-text field rather
 * than render an empty or partial dropdown.
 */
export function subdivisionsFor(countryCode: string | undefined): readonly string[] | null {
  if (!countryCode) return null;
  return SUBDIVISIONS[countryCode.toUpperCase()] ?? null;
}

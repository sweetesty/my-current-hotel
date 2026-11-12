/**
 * Why somebody cancelled, in machine form and in English.
 *
 * The cancel form stores a KEY — "found_alternative" — which is right: a
 * free-text reason cannot be counted, and knowing how many people leave
 * because they found somewhere cheaper is the whole point of asking.
 *
 * But nothing ever translated it back. A guest opening their trips saw
 *
 *     found_alternative
 *
 * printed in a box on their own cancelled booking, which reads like a
 * database leaking through the page — and on the one screen where somebody
 * is already unhappy.
 *
 * Shared rather than duplicated because the form, the trip card, the trip
 * page and the host's reservation list all show it, and four copies of this
 * list is four chances for one of them to fall behind.
 */

export const CANCELLATION_REASONS = [
  {
    key: "plans_changed",
    label: "My plans changed",
    detail: "Dates no longer work, trip postponed or cancelled.",
  },
  {
    key: "found_alternative",
    label: "I found somewhere else",
    detail: "Helps us understand what we're missing.",
  },
  {
    key: "price",
    label: "The total was more than I expected",
    detail: "Tell us which part — it's useful.",
  },
  {
    key: "host_unresponsive",
    label: "The host hasn't replied",
    detail: "We follow this up with the host.",
  },
  {
    key: "property_concern",
    label: "I'm concerned about the property",
    detail: "Flags the listing for review by our team.",
  },
  { key: "other", label: "Something else", detail: "" },
] as const;

/**
 * A reason as a person should read it.
 *
 * Anything that is not a known key is returned unchanged, because the column
 * also holds genuine sentences — hosts and the hold sweeper write things like
 * "Burst pipe in the main bathroom — property unusable" and "Payment not
 * completed before the hold expired". Those are already English and must not
 * be mangled by a lookup that does not recognise them.
 */
export function cancellationReasonLabel(reason: string | null | undefined): string | null {
  if (!reason) return null;

  const match = CANCELLATION_REASONS.find((r) => r.key === reason);
  return match ? match.label : reason;
}

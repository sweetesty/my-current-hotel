/**
 * Sister products.
 *
 * AutoGo is car rental, run by the same owner as this platform. It is a
 * SEPARATE site with its own inventory, accounts and checkout — we link to it,
 * we do not pretend to carry its stock.
 *
 * That distinction is the whole design here. Booking.com surfaces car rental
 * as a product tab and then keeps you inside Booking.com. We cannot do the
 * second half honestly: we have no car inventory, no rental prices and no
 * ability to take a car booking. Showing a fake "from ₦15,000/day" card that
 * dumps the guest on another site after they have mentally committed is worse
 * than a clearly-labelled link.
 *
 * So: the entry points look native, and every one of them states plainly that
 * it opens autogo.ng. If a real integration lands later — shared sign-in, a
 * quote API, cars at checkout — this is the single place the URLs live.
 */

export type PartnerProduct = {
  key: string;
  label: string;
  /** Shown under the label in cross-sell blocks. */
  tagline: string;
  href: string;
  /** lucide-react icon name, resolved where it is rendered. */
  icon: string;
  /** True when the destination is a different site, not another route here. */
  external: boolean;
};

export const AUTOGO_URL = "https://www.autogo.ng";

/**
 * The product strip in the header. "Stays" is this site; anything else is a
 * sister product.
 */
export const PRODUCTS: PartnerProduct[] = [
  {
    key: "stays",
    label: "Stays",
    tagline: "Apartments, hotels, villas and more",
    href: "/search",
    icon: "BedDouble",
    external: false,
  },
  {
    key: "cars",
    label: "Car rentals",
    tagline: "Self-drive and chauffeur hire across Nigeria",
    href: AUTOGO_URL,
    icon: "Car",
    external: true,
  },
];

/** Deep link into AutoGo pre-filled with where and when the guest is staying. */
export function autogoSearchUrl(opts?: {
  city?: string;
  pickUp?: string;
  dropOff?: string;
}) {
  const url = new URL(AUTOGO_URL);

  // Query names are a guess at AutoGo's own parameters and are harmless if
  // wrong — an unrecognised parameter lands on their homepage rather than
  // erroring. Confirm them against AutoGo and tighten this when the two sites
  // are properly joined up.
  if (opts?.city) url.searchParams.set("location", opts.city);
  if (opts?.pickUp) url.searchParams.set("pickup", opts.pickUp);
  if (opts?.dropOff) url.searchParams.set("dropoff", opts.dropOff);

  // Lets AutoGo see how much traffic this platform sends, without any
  // personal data crossing between the two.
  url.searchParams.set("utm_source", "mycurrenthotel");
  url.searchParams.set("utm_medium", "referral");

  return url.toString();
}

import { NextResponse, type NextRequest } from "next/server";

/**
 * Address search that does not depend on a billing account.
 *
 * Google was the obvious choice and cannot be used: this project has no
 * billing enabled, so Geocoding answers REQUEST_DENIED and the legacy Places
 * API is switched off. Both are console settings rather than code, and a host
 * cannot be asked to wait for somebody to add a credit card before they can
 * type their own address.
 *
 * Nominatim is OpenStreetMap's geocoder — free, no key, and good enough for
 * "which building is this". It is weaker than Google on informal Nigerian
 * addresses, which is exactly why the field still accepts anything typed: the
 * suggestions are an accelerator, never a gate.
 *
 * PROXIED RATHER THAN CALLED FROM THE BROWSER, for three reasons: the usage
 * policy requires a identifying User-Agent we can only set server-side, it
 * keeps visitors' IP addresses out of a third party's logs, and it lets the
 * response be cached so repeated keystrokes for the same town cost nothing.
 */

export const runtime = "nodejs";

/**
 * Nominatim asks for no more than one request a second and a contactable
 * agent. Honouring that is the price of a free service; ignoring it is how
 * the whole platform gets blocked.
 */
const USER_AGENT =
  process.env.NOMINATIM_USER_AGENT ??
  "MyCurrentHotel/1.0 (listing address lookup; contact via mycurrenthotel.com)";

/** One call to Nominatim. Returns the raw rows, or [] on any failure. */
async function lookup(q: string, country?: string) {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", q);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "6");
  if (country && /^[a-z]{2}$/.test(country)) {
    // Bias to the country already chosen on the form, so a host in Abuja is
    // not offered Wuse, Germany.
    url.searchParams.set("countrycodes", country);
  }

  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, "Accept-Language": "en" },
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 86400 },
  });

  if (!response.ok) {
    console.error("geo/search: nominatim returned", response.status);
    return [];
  }

  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  return (await response.json()) as any[];
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const q = params.get("q")?.trim();
  const country = params.get("country")?.toLowerCase();

  // Below three characters every query matches half a continent.
  if (!q || q.length < 3) {
    return NextResponse.json({ results: [] });
  }

  try {
    /* eslint-disable @typescript-eslint/no-explicit-any */
    let rows = (await lookup(q, country)) as any[];

    /**
     * Nothing for the full address? Try the area at the end of it.
     *
     * "10 Kayes Street Wuse Wupa" returns nothing from OpenStreetMap — that
     * street simply is not in the map — while "Wuse Wupa" returns the
     * district. Most real Nigerian addresses behave this way, so an exact
     * match or nothing means the field looks broken precisely for the people
     * it is meant to serve.
     *
     * Dropping to the last two words gets the neighbourhood, which is what
     * the pin needs to be near. The typed line is kept exactly as written —
     * the suggestion fills the map and the city, never the street.
     *
     * ONE retry only. The upstream service asks for a request a second and
     * this already runs per keystroke-pause; walking every suffix would be
     * both slow and rude. Results are cached for a day.
     */
    const words = q.split(/\s+/).filter(Boolean);
    let approximate = false;

    if (rows.length === 0 && words.length > 2) {
      rows = await lookup(words.slice(-2).join(" "), country);
      approximate = rows.length > 0;
    }

    const results = rows.map((row) => {
      const a = row.address ?? {};

      /**
       * A house number and road where they exist, the place's own name
       * otherwise.
       *
       * "Transcorp Hilton" is more use to a driver than the road it stands
       * on, and somebody searching for it meant it.
       */
      const line1 =
        [a.house_number, a.road].filter(Boolean).join(" ") ||
        row.name ||
        (row.display_name ?? "").split(",")[0];

      return {
        label: row.display_name as string,
        addressLine1: line1 as string,
        city: (a.city ?? a.town ?? a.village ?? a.suburb ?? a.county ?? null) as string | null,
        state: (a.state ?? null) as string | null,
        postalCode: (a.postcode ?? null) as string | null,
        countryCode: (a.country_code ?? "").toUpperCase() || null,
        lat: Number(row.lat),
        lng: Number(row.lon),
        /**
         * True when this came from the area fallback rather than the address
         * as typed, so the list can say so instead of implying an exact
         * match it does not have.
         */
        approximate,
      };
    });

    return NextResponse.json(
      { results },
      // A day: addresses do not move, and this keeps repeated typing of the
      // same town off the upstream service entirely.
      { headers: { "Cache-Control": "public, max-age=86400" } },
    );
  } catch (error) {
    // Never fatal. The field stays typeable and the host places the pin.
    console.error("geo/search:", error instanceof Error ? error.message : error);
    return NextResponse.json({ results: [] });
  }
}

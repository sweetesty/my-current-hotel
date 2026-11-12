import { NextResponse, type NextRequest } from "next/server";
import { State, City } from "country-state-city";

/**
 * States and cities, from a dataset rather than from Google.
 *
 * The address form asked a host to type a city and a state as free text, so
 * the same place arrived as "Wuse II", "wuse 2" and "Wuse-II" — and search
 * matches on city, so those are three different places as far as a guest is
 * concerned.
 *
 * Google could have supplied this, and does not: the project has no billing
 * enabled, so Geocoding returns REQUEST_DENIED, and the legacy Places API is
 * switched off. Both are fixable in the Google console, neither is fixable
 * here, and an address form that cannot be completed until somebody adds a
 * credit card is not an address form.
 *
 * country-state-city is a static dataset — 250 countries, every first-level
 * subdivision, and their cities — so this works offline, costs nothing and
 * cannot be refused.
 *
 * SERVED FROM A ROUTE rather than imported into the page. The dataset is
 * several megabytes; bundling it would put all of it on a phone to render
 * one dropdown. Here it stays on the server and the client fetches the few
 * hundred rows it actually needs.
 */

export const runtime = "nodejs";

/**
 * Immutable in practice.
 *
 * Countries and states change about once a decade, so a long cache is safe
 * and keeps this off the critical path of a form somebody is typing into.
 */
const CACHE = "public, max-age=86400, stale-while-revalidate=604800";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const country = params.get("country")?.toUpperCase();
  const state = params.get("state");

  if (!country || !/^[A-Z]{2}$/.test(country)) {
    return NextResponse.json({ error: "A two-letter country code is required." }, { status: 400 });
  }

  /* --------------------------------------------------------- cities ----- */
  if (state) {
    const cities = City.getCitiesOfState(country, state).map((c) => c.name);

    /**
     * A state with no cities in the dataset is normal, not an error.
     *
     * Coverage is uneven — some subdivisions have hundreds of entries and
     * some have none. The client falls back to free text when the list is
     * empty, because a host whose town is missing must still be able to type
     * it.
     */
    return NextResponse.json(
      { cities: [...new Set(cities)].sort() },
      { headers: { "Cache-Control": CACHE } },
    );
  }

  /* --------------------------------------------------------- states ----- */
  const states = State.getStatesOfCountry(country).map((s) => ({
    code: s.isoCode,
    name: s.name,
  }));

  return NextResponse.json(
    { states: states.sort((a, b) => a.name.localeCompare(b.name)) },
    { headers: { "Cache-Control": CACHE } },
  );
}

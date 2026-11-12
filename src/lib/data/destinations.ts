import { DESTINATION_PHOTOS } from "./photos";
import { publishedProperties } from "./properties";
import type { CurrencyCode } from "@/lib/format";

export type Destination = {
  slug: string;
  city: string;
  region: string;
  country: string;
  countryCode: string;
  currency: CurrencyCode;
  lat: number;
  lng: number;
  photo: string;
  blurb: string;
  /** Short reason-to-go shown on the destination tile. */
  highlight: string;
  isFeatured: boolean;
};

export const destinations: Destination[] = [
  {
    slug: "lagos", city: "Lagos", region: "Lagos State", country: "Nigeria", countryCode: "NG",
    currency: "NGN", lat: 6.4541, lng: 3.3947, photo: DESTINATION_PHOTOS.lagos!,
    blurb: "West Africa's loudest, fastest city — music, food and a waterfront that never sits still.",
    highlight: "Nightlife & waterfront", isFeatured: true,
  },
  {
    slug: "abuja", city: "Abuja", region: "FCT", country: "Nigeria", countryCode: "NG",
    currency: "NGN", lat: 9.0765, lng: 7.3986, photo: DESTINATION_PHOTOS.abuja!,
    blurb: "Planned, green and unhurried, with Aso Rock on the skyline and the Gurara falls an hour out.",
    highlight: "Business stays", isFeatured: true,
  },
  {
    slug: "calabar", city: "Calabar", region: "Cross River", country: "Nigeria", countryCode: "NG",
    currency: "NGN", lat: 4.9757, lng: 8.3417, photo: DESTINATION_PHOTOS.calabar!,
    blurb: "Rainforest at the edge of town, the best carnival in the country, and genuinely clean streets.",
    highlight: "Rainforest & carnival", isFeatured: true,
  },
  {
    slug: "jos", city: "Jos", region: "Plateau State", country: "Nigeria", countryCode: "NG",
    currency: "NGN", lat: 9.8965, lng: 8.8583, photo: DESTINATION_PHOTOS.jos!,
    blurb: "Twelve hundred metres up, where Nigeria gets cold enough to want a fire in the evening.",
    highlight: "Cool highlands", isFeatured: true,
  },
  {
    slug: "port-harcourt", city: "Port Harcourt", region: "Rivers State", country: "Nigeria", countryCode: "NG",
    currency: "NGN", lat: 4.8156, lng: 7.0498, photo: DESTINATION_PHOTOS["port-harcourt"]!,
    blurb: "The delta's working city — river creeks, oil money and a serious appetite for grilled fish.",
    highlight: "Delta & business", isFeatured: false,
  },
  {
    slug: "cape-town", city: "Cape Town", region: "Western Cape", country: "South Africa", countryCode: "ZA",
    currency: "ZAR", lat: -33.9249, lng: 18.4241, photo: DESTINATION_PHOTOS["cape-town"]!,
    blurb: "A mountain in the middle of the city and two oceans to choose between.",
    highlight: "Mountain & coast", isFeatured: true,
  },
  {
    slug: "accra", city: "Accra", region: "Greater Accra", country: "Ghana", countryCode: "GH",
    currency: "GHS", lat: 5.6037, lng: -0.1870, photo: DESTINATION_PHOTOS.accra!,
    blurb: "Easy-going Atlantic capital with a fierce live music scene and very good food.",
    highlight: "Coast & music", isFeatured: true,
  },
  {
    slug: "nairobi", city: "Nairobi", region: "Nairobi County", country: "Kenya", countryCode: "KE",
    currency: "KES", lat: -1.2864, lng: 36.8172, photo: DESTINATION_PHOTOS.nairobi!,
    blurb: "The only capital on earth with a national park inside the city limits.",
    highlight: "Safari gateway", isFeatured: false,
  },
  {
    slug: "zanzibar", city: "Zanzibar", region: "Zanzibar", country: "Tanzania", countryCode: "TZ",
    currency: "USD", lat: -6.1659, lng: 39.2026, photo: DESTINATION_PHOTOS.zanzibar!,
    blurb: "Stone Town's alleys at one end of the island, white sand and kite sails at the other.",
    highlight: "Beaches", isFeatured: true,
  },
  {
    slug: "marrakech", city: "Marrakech", region: "Marrakech-Safi", country: "Morocco", countryCode: "MA",
    currency: "EUR", lat: 31.6295, lng: -7.9811, photo: DESTINATION_PHOTOS.marrakech!,
    blurb: "A walled medina that has not changed its street plan in nine hundred years.",
    highlight: "Medina & riads", isFeatured: true,
  },
  {
    slug: "lisbon", city: "Lisbon", region: "Lisboa", country: "Portugal", countryCode: "PT",
    currency: "EUR", lat: 38.7223, lng: -9.1393, photo: DESTINATION_PHOTOS.lisbon!,
    blurb: "Seven hills, tiled facades and the cheapest good coffee in Western Europe.",
    highlight: "City break", isFeatured: false,
  },
  {
    slug: "dubai", city: "Dubai", region: "Dubai", country: "United Arab Emirates", countryCode: "AE",
    currency: "AED", lat: 25.2048, lng: 55.2708, photo: DESTINATION_PHOTOS.dubai!,
    blurb: "A four-hour flight from Lagos, and the easiest long weekend in the Gulf.",
    highlight: "Shopping & sun", isFeatured: false,
  },
];

export const destinationsBySlug = Object.fromEntries(
  destinations.map((d) => [d.slug, d]),
) as Record<string, Destination>;

export const featuredDestinations = destinations.filter((d) => d.isFeatured);

/** Live listing count per city, so destination tiles never show a made-up number. */
export function propertyCountFor(city: string) {
  return publishedProperties.filter((p) => p.city === city).length;
}

export function cheapestInCity(city: string) {
  const inCity = publishedProperties.filter((p) => p.city === city);
  if (!inCity.length) return null;
  return inCity.reduce((min, p) => (p.minNightlyMinor < min.minNightlyMinor ? p : min));
}

/* ------------------------------------------------------------ autocomplete */

export type Suggestion = {
  id: string;
  kind: "city" | "country" | "property" | "region";
  label: string;
  sublabel: string;
  href: string;
  icon: "MapPin" | "Globe" | "Building2" | "Map";
  count?: number;
};

/** Destination autocomplete. In production this is a debounced server lookup. */
export function suggestDestinations(query: string, limit = 7): Suggestion[] {
  const q = query.trim().toLowerCase();

  const cities: Suggestion[] = destinations.map((d) => ({
    id: `city_${d.slug}`,
    kind: "city",
    label: `${d.city}, ${d.country}`,
    sublabel: d.highlight,
    href: `/search?place=${d.slug}`,
    icon: "MapPin",
    count: propertyCountFor(d.city),
  }));

  const countries: Suggestion[] = [...new Set(destinations.map((d) => d.country))].map((country) => ({
    id: `country_${country}`,
    kind: "country",
    label: country,
    sublabel: `${destinations.filter((d) => d.country === country).length} destinations`,
    href: `/search?place=${encodeURIComponent(country.toLowerCase())}`,
    icon: "Globe",
    count: publishedProperties.filter((p) => p.country === country).length,
  }));

  const props: Suggestion[] = publishedProperties.map((p) => ({
    id: `prop_${p.id}`,
    kind: "property",
    label: p.title,
    sublabel: `${p.neighbourhood ?? p.city}, ${p.country}`,
    href: `/rooms/${p.slug}`,
    icon: "Building2",
  }));

  const all = [...cities, ...countries, ...props];

  if (!q) {
    // Empty query shows the most-booked destinations rather than nothing.
    return cities
      .filter((c) => (c.count ?? 0) > 0)
      .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
      .slice(0, limit);
  }

  const scored = all
    .map((s) => {
      const label = s.label.toLowerCase();
      const sub = s.sublabel.toLowerCase();
      let score = 0;
      if (label.startsWith(q)) score = 100;
      else if (label.includes(q)) score = 60;
      else if (sub.includes(q)) score = 30;
      if (s.kind === "city") score += 15;
      if (s.kind === "country") score += 8;
      return { s, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return scored.map((x) => x.s);
}

/** Resolve a `place` query param to a city/country filter. */
export function resolvePlace(place: string | undefined) {
  if (!place) return null;
  const q = place.toLowerCase().trim();
  const byCitySlug = destinationsBySlug[q];
  if (byCitySlug) return { kind: "city" as const, value: byCitySlug.city, destination: byCitySlug };

  const byCityName = destinations.find((d) => d.city.toLowerCase() === q);
  if (byCityName) return { kind: "city" as const, value: byCityName.city, destination: byCityName };

  const country = destinations.find((d) => d.country.toLowerCase() === q);
  if (country) return { kind: "country" as const, value: country.country, destination: null };

  /**
   * "Lagos, Nigeria" — the form the suggestion list actually shows.
   *
   * The destination field used to chop the country off before storing it
   * (`label.split(",")[0]`) precisely so the exact-city match above would
   * hit. That worked and read badly: a guest picked "Lagos, Nigeria" from
   * the list and the box they had just clicked said only "Lagos", as though
   * their choice had been partly discarded.
   *
   * Teaching the resolver the fuller form is the better half of that trade.
   * It also makes a pasted or shared URL carrying "lagos, nigeria" resolve
   * to the city rather than falling through to a loose text match.
   */
  const [cityPart, countryPart] = q.split(",").map((part) => part.trim());

  if (cityPart && countryPart) {
    const both = destinations.find(
      (d) => d.city.toLowerCase() === cityPart && d.country.toLowerCase() === countryPart,
    );
    if (both) return { kind: "city" as const, value: both.city, destination: both };
  }

  // A city named with something else after the comma — a region, say. The
  // city is the part that narrows the search, so it still counts.
  if (cityPart) {
    const cityOnly = destinations.find((d) => d.city.toLowerCase() === cityPart);
    if (cityOnly) return { kind: "city" as const, value: cityOnly.city, destination: cityOnly };
  }

  return { kind: "free" as const, value: place, destination: null };
}

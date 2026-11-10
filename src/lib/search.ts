import { z } from "zod";

import { propertyHasAvailability } from "@/lib/availability";
import { resolvePlace } from "@/lib/data/destinations";
import { publishedProperties } from "@/lib/data/properties";
import { AMENITY_BY_KEY } from "@/lib/data/taxonomy";
import type { Property, PropertyCategory, PropertyTypeKey, SortKey } from "@/lib/data/types";
import { usersById } from "@/lib/data/users";
import { convertMinor } from "@/lib/format";

/**
 * Search.
 *
 * The URL query string is the only state. `SearchParamsSchema` is the contract
 * between the URL and the server — invalid params are coerced to sane defaults
 * rather than throwing, because a malformed link in a WhatsApp group should
 * still return results rather than an error page.
 */

/* ---------------------------------------------------------------- schema */

const csv = <T extends string>(allowed: readonly T[]) =>
  z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((s): s is T => (allowed as readonly string[]).includes(s)),
    );

const PROPERTY_TYPE_KEYS = [
  "apartment", "villa", "hotel_room", "guesthouse", "cabin", "serviced_apartment",
  "hostel_bed", "boutique_hotel", "resort", "unique_stay",
] as const satisfies readonly PropertyTypeKey[];

const CATEGORY_KEYS = ["entire_place", "private_room", "shared_room", "hotel"] as const satisfies readonly PropertyCategory[];

const SORT_KEYS = ["recommended", "price_asc", "price_desc", "rating_desc", "distance_asc", "newest"] as const;

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .catch(undefined);

const intIn = (min: number, max: number, fallback: number) =>
  z.coerce.number().int().min(min).max(max).catch(fallback);

export const SearchParamsSchema = z.object({
  place: z.string().trim().max(120).optional().catch(undefined),
  from: isoDate,
  to: isoDate,
  adults: intIn(1, 16, 2),
  children: intIn(0, 10, 0),
  infants: intIn(0, 5, 0),
  rooms: intIn(1, 8, 1),
  /** Price bounds are expressed in NGN major units so the URL stays human-readable. */
  priceMin: z.coerce.number().int().min(0).optional().catch(undefined),
  priceMax: z.coerce.number().int().min(0).optional().catch(undefined),
  type: csv(PROPERTY_TYPE_KEYS),
  category: csv(CATEGORY_KEYS),
  amenities: csv(Object.keys(AMENITY_BY_KEY) as [string, ...string[]]),
  rating: z.coerce.number().min(0).max(5).optional().catch(undefined),
  bedrooms: z.coerce.number().int().min(0).max(10).optional().catch(undefined),
  instant: z.enum(["1"]).optional().catch(undefined),
  superhost: z.enum(["1"]).optional().catch(undefined),
  freeCancel: z.enum(["1"]).optional().catch(undefined),
  sort: z.enum(SORT_KEYS).catch("recommended"),
  page: intIn(1, 100, 1),
});

export type SearchParams = z.infer<typeof SearchParamsSchema>;

export function parseSearchParams(input: Record<string, string | string[] | undefined>): SearchParams {
  const flat = Object.fromEntries(
    Object.entries(input).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]),
  );
  // `.catch()` on every field means this never throws; worst case we get defaults.
  return SearchParamsSchema.parse(flat);
}

export function buildSearchHref(params: Partial<SearchParams>, base: SearchParams): string {
  const next = { ...base, ...params };
  const q = new URLSearchParams();

  if (next.place) q.set("place", next.place);
  if (next.from) q.set("from", next.from);
  if (next.to) q.set("to", next.to);
  if (next.adults !== 2) q.set("adults", String(next.adults));
  if (next.children) q.set("children", String(next.children));
  if (next.infants) q.set("infants", String(next.infants));
  if (next.rooms !== 1) q.set("rooms", String(next.rooms));
  if (next.priceMin != null) q.set("priceMin", String(next.priceMin));
  if (next.priceMax != null) q.set("priceMax", String(next.priceMax));
  if (next.type.length) q.set("type", next.type.join(","));
  if (next.category.length) q.set("category", next.category.join(","));
  if (next.amenities.length) q.set("amenities", next.amenities.join(","));
  if (next.rating != null) q.set("rating", String(next.rating));
  if (next.bedrooms != null) q.set("bedrooms", String(next.bedrooms));
  if (next.instant) q.set("instant", "1");
  if (next.superhost) q.set("superhost", "1");
  if (next.freeCancel) q.set("freeCancel", "1");
  if (next.sort !== "recommended") q.set("sort", next.sort);
  if (next.page && next.page > 1) q.set("page", String(next.page));

  const s = q.toString();
  return s ? `/search?${s}` : "/search";
}

/* -------------------------------------------------------------- matching */

const FREE_CANCEL_TIERS = new Set(["flexible", "moderate", "firm"]);

/** Cross-currency price comparison runs in a single reference currency (NGN). */
function priceInNgn(property: Property) {
  return convertMinor(property.minNightlyMinor, property.currency, "NGN");
}

type Predicate = { key: string; test: (p: Property) => boolean };

function buildPredicates(params: SearchParams, superhostIds: ReadonlySet<string>): Predicate[] {
  const preds: Predicate[] = [];
  const place = resolvePlace(params.place);

  if (place) {
    preds.push({
      key: "place",
      test: (p) => {
        if (place.kind === "city") return p.city === place.value;
        if (place.kind === "country") return p.country === place.value;
        const q = place.value.toLowerCase();
        return (
          p.city.toLowerCase().includes(q) ||
          p.country.toLowerCase().includes(q) ||
          (p.neighbourhood ?? "").toLowerCase().includes(q) ||
          p.title.toLowerCase().includes(q)
        );
      },
    });
  }

  if (params.from && params.to) {
    preds.push({
      key: "dates",
      test: (p) =>
        propertyHasAvailability(
          p,
          { checkIn: params.from!, checkOut: params.to! },
          { adults: params.adults, children: params.children },
          params.rooms,
        ),
    });
  } else {
    preds.push({
      key: "capacity",
      test: (p) => p.maxOccupancy * params.rooms >= params.adults + params.children,
    });
  }

  if (params.priceMin != null) {
    preds.push({ key: "priceMin", test: (p) => priceInNgn(p) >= params.priceMin! * 100 });
  }
  if (params.priceMax != null) {
    preds.push({ key: "priceMax", test: (p) => priceInNgn(p) <= params.priceMax! * 100 });
  }
  if (params.type.length) {
    preds.push({ key: "type", test: (p) => params.type.includes(p.propertyType) });
  }
  if (params.category.length) {
    preds.push({ key: "category", test: (p) => params.category.includes(p.category) });
  }
  if (params.amenities.length) {
    preds.push({
      key: "amenities",
      test: (p) => params.amenities.every((a) => p.amenityKeys.includes(a)),
    });
  }
  if (params.rating != null) {
    preds.push({ key: "rating", test: (p) => p.ratingAvg >= params.rating! });
  }
  if (params.bedrooms != null) {
    preds.push({
      key: "bedrooms",
      test: (p) => p.units.some((u) => u.bedrooms >= params.bedrooms!),
    });
  }
  if (params.instant) {
    preds.push({ key: "instant", test: (p) => p.bookingMode === "instant" });
  }
  if (params.superhost) {
    preds.push({ key: "superhost", test: (p) => superhostIds.has(p.hostId) });
  }
  if (params.freeCancel) {
    preds.push({ key: "freeCancel", test: (p) => FREE_CANCEL_TIERS.has(p.cancellationTier) });
  }

  return preds;
}

/* --------------------------------------------------------------- ranking */

/**
 * "Recommended" blends rating, review volume, popularity and photo count.
 * Deliberately transparent and deterministic — a marketplace that cannot explain
 * its own ranking cannot defend it to hosts.
 */
function recommendedScore(p: Property, superhostIds: ReadonlySet<string>) {
  const ratingScore = (p.ratingAvg / 5) * 40;
  const volumeScore = Math.min(1, Math.log10(p.ratingCount + 1) / 3) * 20;
  const popularityScore = (p.popularityScore / 100) * 25;
  const completeness = Math.min(1, p.photos.length / 6) * 10;
  const superhost = superhostIds.has(p.hostId) ? 5 : 0;
  return ratingScore + volumeScore + popularityScore + completeness + superhost;
}

function sortProperties(list: Property[], sort: SortKey, superhostIds: ReadonlySet<string>): Property[] {
  const sorted = [...list];
  switch (sort) {
    case "price_asc":
      return sorted.sort((a, b) => priceInNgn(a) - priceInNgn(b));
    case "price_desc":
      return sorted.sort((a, b) => priceInNgn(b) - priceInNgn(a));
    case "rating_desc":
      return sorted.sort((a, b) => b.ratingAvg - a.ratingAvg || b.ratingCount - a.ratingCount);
    case "distance_asc":
      return sorted.sort(
        (a, b) => (a.distanceToCentreKm ?? 999) - (b.distanceToCentreKm ?? 999),
      );
    case "newest":
      return sorted.sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
    default:
      return sorted.sort((a, b) => recommendedScore(b, superhostIds) - recommendedScore(a, superhostIds));
  }
}

/* ---------------------------------------------------------------- facets */

export type Facet = { key: string; label: string; count: number };

/**
 * Facet counts are computed with that facet's own filter removed, so a filter
 * never shows "(0)" next to the option the user has already chosen.
 */
function facetCount(all: Property[], preds: Predicate[], excludeKey: string, test: (p: Property) => boolean) {
  const others = preds.filter((p) => p.key !== excludeKey);
  return all.filter((p) => others.every((pred) => pred.test(p)) && test(p)).length;
}

export type SearchResult = {
  params: SearchParams;
  properties: Property[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  facets: {
    types: Facet[];
    categories: Facet[];
    amenities: Facet[];
    instant: number;
    superhost: number;
    freeCancel: number;
  };
  priceRange: { minMinor: number; maxMinor: number };
  appliedFilterCount: number;
  place: ReturnType<typeof resolvePlace>;
};

export const PAGE_SIZE = 12;

/**
 * Run a search over a catalogue.
 *
 * The catalogue is INJECTED rather than imported, so this module stays a pure
 * function of its inputs. It was reading the fixture array directly, which
 * made it impossible to search real data without rewriting the engine — and
 * impossible to unit-test against a known set without mutating a global.
 *
 * `superhostIds` comes in for the same reason: the engine needs to know which
 * hosts are superhosts to filter and rank, and looking that up itself would
 * drag a second data source in behind the caller's back.
 */
export function searchListings(
  params: SearchParams,
  catalogue: Property[] = publishedProperties,
  superhostIds: ReadonlySet<string> = new Set(
    Object.values(usersById)
      .filter((u) => u.isSuperhost)
      .map((u) => u.id),
  ),
): SearchResult {
  const all = catalogue;
  const preds = buildPredicates(params, superhostIds);

  const matched = all.filter((p) => preds.every((pred) => pred.test(p)));
  const sorted = sortProperties(matched, params.sort, superhostIds);

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const page = Math.min(params.page, totalPages);
  const pageItems = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const typeFacets: Facet[] = PROPERTY_TYPE_KEYS.map((key) => ({
    key,
    label: key,
    count: facetCount(all, preds, "type", (p) => p.propertyType === key),
  })).filter((f) => f.count > 0 || params.type.includes(f.key as PropertyTypeKey));

  const categoryFacets: Facet[] = CATEGORY_KEYS.map((key) => ({
    key,
    label: key,
    count: facetCount(all, preds, "category", (p) => p.category === key),
  })).filter((f) => f.count > 0 || params.category.includes(f.key as PropertyCategory));

  const amenityFacets: Facet[] = Object.values(AMENITY_BY_KEY)
    .filter((a) => a.isFilterable)
    .map((a) => ({
      key: a.key,
      label: a.label,
      count: facetCount(all, preds, "amenities", (p) => p.amenityKeys.includes(a.key)),
    }))
    .filter((f) => f.count > 0 || params.amenities.includes(f.key));

  const pricesNgn = all.map(priceInNgn);

  const appliedFilterCount =
    params.type.length +
    params.category.length +
    params.amenities.length +
    (params.rating != null ? 1 : 0) +
    (params.bedrooms != null ? 1 : 0) +
    (params.priceMin != null || params.priceMax != null ? 1 : 0) +
    (params.instant ? 1 : 0) +
    (params.superhost ? 1 : 0) +
    (params.freeCancel ? 1 : 0);

  return {
    params,
    properties: pageItems,
    total: sorted.length,
    page,
    pageSize: PAGE_SIZE,
    totalPages,
    facets: {
      types: typeFacets,
      categories: categoryFacets,
      amenities: amenityFacets,
      instant: facetCount(all, preds, "instant", (p) => p.bookingMode === "instant"),
      superhost: facetCount(all, preds, "superhost", (p) => !!usersById[p.hostId]?.isSuperhost),
      freeCancel: facetCount(all, preds, "freeCancel", (p) => FREE_CANCEL_TIERS.has(p.cancellationTier)),
    },
    priceRange: {
      minMinor: pricesNgn.length ? Math.min(...pricesNgn) : 0,
      maxMinor: pricesNgn.length ? Math.max(...pricesNgn) : 0,
    },
    appliedFilterCount,
    place: resolvePlace(params.place),
  };
}

/**
 * When a search returns nothing, work out which single filter is costing the
 * most results so the empty state can offer a specific fix rather than
 * "try changing your filters".
 */
export function suggestRelaxation(params: SearchParams): { key: string; label: string; patch: Partial<SearchParams> } | null {
  const candidates: { key: string; label: string; patch: Partial<SearchParams> }[] = [];

  if (params.amenities.length) {
    candidates.push({ key: "amenities", label: "Clear amenity filters", patch: { amenities: [] } });
  }
  if (params.priceMax != null) {
    candidates.push({ key: "priceMax", label: "Remove the maximum price", patch: { priceMax: undefined } });
  }
  if (params.type.length) {
    candidates.push({ key: "type", label: "Allow any property type", patch: { type: [] } });
  }
  if (params.rating != null) {
    candidates.push({ key: "rating", label: "Remove the rating filter", patch: { rating: undefined } });
  }
  if (params.from && params.to) {
    candidates.push({ key: "dates", label: "Search without dates", patch: { from: undefined, to: undefined } });
  }

  for (const c of candidates) {
    const relaxed = searchListings({ ...params, ...c.patch, page: 1 });
    if (relaxed.total > 0) return c;
  }
  return null;
}

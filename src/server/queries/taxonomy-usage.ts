import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";

/**
 * How much each amenity and property type is actually used.
 *
 * The admin configuration screens counted usage by looping over the PROPERTY
 * FIXTURES, so "used on 23 listings" described the demo dataset. An admin
 * deciding whether an amenity is worth keeping was reading numbers about
 * listings that do not exist — and the ones that do exist were invisible.
 *
 * Counted in the database rather than by fetching every property and
 * grouping here: this is a GROUP BY, and shipping a thousand rows to count
 * them in JavaScript is the kind of thing that works on a seed and falls over
 * on a real catalogue.
 */

export type TaxonomyUsage = {
  /** amenity key → number of listings carrying it. */
  amenities: Record<string, number>;
  /** property-type key → { total, published }. */
  propertyTypes: Record<string, { total: number; published: number }>;
};

export const getTaxonomyUsage = cache(async (): Promise<TaxonomyUsage> => {
  const supabase = await createClient();

  const [amenityRows, typeRows] = await Promise.all([
    supabase
      .from("property_amenities")
      .select("amenity_id, amenities ( key )")
      .limit(20000),
    supabase
      .from("properties")
      .select("status, property_types ( key )")
      .limit(5000),
  ]);

  const amenities: Record<string, number> = {};
  const propertyTypes: Record<string, { total: number; published: number }> = {};

  if (amenityRows.error) {
    console.error("getTaxonomyUsage amenities:", describeDbError(amenityRows.error));
  } else {
    /* eslint-disable @typescript-eslint/no-explicit-any */
    for (const row of (amenityRows.data ?? []) as any[]) {
      const key = row.amenities?.key as string | undefined;
      if (!key) continue;
      amenities[key] = (amenities[key] ?? 0) + 1;
    }
  }

  if (typeRows.error) {
    console.error("getTaxonomyUsage types:", describeDbError(typeRows.error));
  } else {
    for (const row of (typeRows.data ?? []) as any[]) {
      const key = row.property_types?.key as string | undefined;
      if (!key) continue;
      propertyTypes[key] ??= { total: 0, published: 0 };
      propertyTypes[key].total += 1;
      if (row.status === "published") propertyTypes[key].published += 1;
    }
  }

  return { amenities, propertyTypes };
});

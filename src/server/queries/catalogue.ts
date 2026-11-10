import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { getPublishedProperties } from "./properties";
import type { Property } from "@/lib/data/types";

/**
 * The searchable catalogue: every published listing, plus the superhost set.
 *
 * Bundled into one call because the search engine needs both and fetching them
 * separately from two places invites them being fetched twice. `cache()`
 * dedupes within a render pass, so the search page, its metadata function and
 * the map pane share a single pair of queries.
 *
 * Superhost status lives on the host's profile, not on the listing, so it
 * cannot come back from the properties query. Loading it as a Set rather than
 * a map of profiles keeps the engine's job to "is this host a superhost" —
 * everything else about the host is the listing page's business.
 */
export const getCatalogue = cache(
  async (): Promise<{ properties: Property[]; superhostIds: Set<string> }> => {
    const base = await getPublishedProperties();

    const hostIds = [...new Set(base.map((p) => p.hostId))];
    if (hostIds.length === 0) return { properties: base, superhostIds: new Set() };

    const supabase = await createClient();

    /**
     * Coordinates come from an RPC, in ONE call for the whole result set.
     *
     * The property rows carry no lat/lng — the geography columns are not
     * selectable, so toProperty() leaves them at 0. Handing those straight to
     * the map put every pin at 0,0, stacked in the Gulf of Guinea. The map
     * looked broken; the data was simply absent.
     *
     * Batched deliberately: the single-row get_approx_location() in a loop
     * would be one round trip per pin.
     */
    const [{ data: coordRows }, { data, error }] = await Promise.all([
      supabase.rpc("get_approx_locations", { p_property_ids: base.map((p) => p.id) }),
      supabase
        .from("public_profiles")
        .select("id, is_superhost")
        .in("id", hostIds)
        .eq("is_superhost", true),
    ]);

    const coords = new Map(
      (coordRows ?? []).map((row) => [row.property_id as string, row]),
    );

    const properties = base.map((p) => {
      const point = coords.get(p.id);
      return point ? { ...p, lat: point.lat as number, lng: point.lng as number } : p;
    });

    if (error) {
      /**
       * Degrade rather than fail. A superhost badge missing is cosmetic; a
       * search page returning 500 because a decoration could not load is not.
       * Logged so it does not pass silently.
       */
      console.error("getCatalogue superhosts:", error.message);
      return { properties, superhostIds: new Set() };
    }

    return {
      properties,
      superhostIds: new Set((data ?? []).map((row) => row.id as string)),
    };
  },
);

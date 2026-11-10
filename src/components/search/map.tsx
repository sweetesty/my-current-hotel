"use client";

import { GoogleMapPane } from "./google-map-pane";
import { MapPane } from "./map-pane";
import type { Property } from "@/lib/data/types";

/**
 * Map provider switch.
 *
 * Every caller imports from here, never from a provider directly, so swapping
 * is a one-line environment change rather than a refactor.
 *
 *   google   — richer POI data and Street View, bills per map load, needs a
 *              restricted key
 *   maplibre — free CARTO/OpenStreetMap tiles, no key, no billing
 *
 * Google is the default when a key is present. If the key is missing we fall
 * back to MapLibre rather than rendering a broken map — a missing key is a
 * configuration mistake, and a working free map beats an error box.
 */
export type MapProps = {
  properties: Property[];
  activeId?: string | null;
  onActiveChange?: (id: string | null) => void;
  className?: string;
};

const PROVIDER = process.env.NEXT_PUBLIC_MAP_PROVIDER ?? "maplibre";
const HAS_GOOGLE_KEY = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY);

export function Map(props: MapProps) {
  if (PROVIDER === "google" && HAS_GOOGLE_KEY) {
    return <GoogleMapPane {...props} />;
  }

  if (PROVIDER === "google" && !HAS_GOOGLE_KEY && process.env.NODE_ENV !== "production") {
    console.warn(
      "[map] NEXT_PUBLIC_MAP_PROVIDER is \"google\" but NEXT_PUBLIC_GOOGLE_MAPS_API_KEY " +
        "is not set. Falling back to MapLibre.",
    );
  }

  return <MapPane {...props} />;
}

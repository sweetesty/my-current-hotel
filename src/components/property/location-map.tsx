"use client";

import { GooglePropertyLocationMap } from "./google-location-map";
import { MapLibreLocationMap } from "./maplibre-location-map";

/**
 * Provider switch for the listing location map.
 *
 * Mirrors components/search/map.tsx so both maps on the site obey the same
 * NEXT_PUBLIC_MAP_PROVIDER setting — having the search map on Google and the
 * listing map on MapLibre would be a visible inconsistency on the same visit.
 *
 * Falls back to MapLibre when the provider is "google" but no key is present:
 * a missing key is a configuration mistake, and a working free map beats an
 * error box on a page a guest is deciding from.
 */
export type LocationMapProps = {
  lat: number;
  lng: number;
  /** Radius of the privacy circle in metres. Wider than the upstream jitter. */
  radiusMetres?: number;
  label: string;
};

const PROVIDER = process.env.NEXT_PUBLIC_MAP_PROVIDER ?? "maplibre";
const HAS_GOOGLE_KEY = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY);

export function PropertyLocationMap(props: LocationMapProps) {
  if (PROVIDER === "google" && HAS_GOOGLE_KEY) {
    return <GooglePropertyLocationMap {...props} />;
  }

  if (PROVIDER === "google" && !HAS_GOOGLE_KEY && process.env.NODE_ENV !== "production") {
    console.warn(
      '[location-map] NEXT_PUBLIC_MAP_PROVIDER is "google" but ' +
        "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is not set. Falling back to MapLibre.",
    );
  }

  return <MapLibreLocationMap {...props} />;
}

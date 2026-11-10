"use client";

import * as React from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as MapLibreMap } from "maplibre-gl";

import { useTheme } from "@/components/theme-provider";

/**
 * Approximate location map for a listing.
 *
 * Replaces a CSS drawing — a grid gradient and a circle — that looked like a
 * map and showed nothing. It rendered the same picture for a flat in Lagos and
 * a cabin in Jos, which is worse than showing no map at all: it implies we
 * told you where the property is.
 *
 * PRIVACY: this deliberately shows a CIRCLE, not a pin. The exact coordinates
 * never reach the browser before a booking is confirmed — the caller passes a
 * jittered centre, and the circle's radius is wide enough that the offset is
 * not recoverable by comparing it against the circle's edge.
 *
 * Interaction is limited to pan and zoom. No geolocation prompt, no Street
 * View: both invite the reader to pinpoint a building, which is the thing this
 * component exists to prevent.
 */

const STYLE_LIGHT =
  process.env.NEXT_PUBLIC_MAP_TILES_LIGHT ??
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

const STYLE_DARK =
  process.env.NEXT_PUBLIC_MAP_TILES_DARK ??
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

// Same reasoning as map-pane.tsx: Turbopack does not resolve MapLibre's worker
// URL, so point it at the copy served from /public.
if (typeof window !== "undefined") {
  maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.js");
}

/** Metres to a rough degree delta, used only to frame the initial view. */
function degreesForMetres(metres: number, lat: number) {
  return { lat: metres / 111_320, lng: metres / (111_320 * Math.cos((lat * Math.PI) / 180)) };
}

export function MapLibreLocationMap({
  lat,
  lng,
  radiusMetres = 650,
  label,
}: {
  lat: number;
  lng: number;
  /** Radius of the privacy circle. Wider than the jitter applied upstream. */
  radiusMetres?: number;
  label: string;
}) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<MapLibreMap | null>(null);
  const { resolvedTheme } = useTheme();
  const [failed, setFailed] = React.useState(false);

  /**
   * 0,0 is "Null Island" — a real point in the Gulf of Guinea, and the value
   * every uninitialised coordinate defaults to. Rendering it shows a listing
   * adrift in the ocean, which looks like a map bug rather than a data bug and
   * sends you debugging the wrong thing. It happened once already, when the
   * query layer left lat/lng at 0 and the caller passed them straight here.
   */
  const missingCoordinates = lat === 0 && lng === 0;

  React.useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const delta = degreesForMetres(radiusMetres * 2.2, lat);

    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: resolvedTheme === "dark" ? STYLE_DARK : STYLE_LIGHT,
        bounds: [
          [lng - delta.lng, lat - delta.lat],
          [lng + delta.lng, lat + delta.lat],
        ],
        attributionControl: { compact: true },
        // The listing page is long; a stray scroll should not zoom the map
        // out from under the reader.
        scrollZoom: false,
      });
    } catch {
      setFailed(true);
      return;
    }

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    map.on("load", () => {
      // GeoJSON circle rather than a DOM overlay, so it scales correctly with
      // zoom. A fixed-pixel circle would imply a tighter area as you zoom out.
      const points: [number, number][] = [];
      const steps = 72;
      const d = degreesForMetres(radiusMetres, lat);
      for (let i = 0; i <= steps; i++) {
        const theta = (i / steps) * 2 * Math.PI;
        points.push([lng + d.lng * Math.cos(theta), lat + d.lat * Math.sin(theta)]);
      }

      map.addSource("area", {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "Polygon", coordinates: [points] },
        },
      });

      map.addLayer({
        id: "area-fill",
        type: "fill",
        source: "area",
        paint: { "fill-color": "#4d9b7d", "fill-opacity": 0.18 },
      });

      map.addLayer({
        id: "area-line",
        type: "line",
        source: "area",
        paint: { "line-color": "#4d9b7d", "line-width": 2, "line-opacity": 0.55 },
      });
    });

    map.on("error", () => setFailed(true));
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // resolvedTheme is handled by the separate effect below so a theme change
    // restyles in place instead of tearing the map down and refetching tiles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, radiusMetres]);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(resolvedTheme === "dark" ? STYLE_DARK : STYLE_LIGHT);
  }, [resolvedTheme]);

  if (missingCoordinates) {
    return (
      <div className="flex aspect-[16/9] items-center justify-center rounded-xl border border-border-subtle bg-bg-subtle p-6 text-center">
        <p className="text-body-sm text-fg-muted">
          Map unavailable for this listing. {label} — the exact address is shared once your
          booking is confirmed.
        </p>
      </div>
    );
  }

  if (failed) {
    return (
      <div className="flex aspect-[16/9] items-center justify-center rounded-xl border border-border-subtle bg-bg-subtle p-6 text-center">
        <p className="text-body-sm text-fg-muted">
          The map could not load. {label} — the exact address is shared once your booking is
          confirmed.
        </p>
      </div>
    );
  }

  return (
    <div className="relative aspect-[16/9] overflow-hidden rounded-xl border border-border-subtle">
      <div ref={containerRef} className="absolute inset-0" aria-label={`Map showing the approximate area of ${label}`} role="img" />
      <p className="pointer-events-none absolute bottom-3 left-4 rounded-full bg-surface/90 px-3 py-1.5 text-body-sm text-fg-muted shadow-e1">
        Approximate area — exact address shared once your booking is confirmed
      </p>
    </div>
  );
}

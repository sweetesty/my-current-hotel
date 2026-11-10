"use client";

import * as React from "react";
import { importLibrary, setOptions } from "@googlemaps/js-api-loader";

import { useTheme } from "@/components/theme-provider";

/**
 * Google Maps variant of the listing location map.
 *
 * Same props and same privacy contract as PropertyLocationMap: a CIRCLE, never
 * a pin. google.maps.Circle takes a radius in METRES and scales with zoom on
 * its own, so the area a reader sees stays honest at every zoom level.
 *
 * Deliberately disabled: Street View, the fullscreen control, POI clicks and
 * scroll zoom. The first three all invite pinpointing a building, which is the
 * thing this component exists to prevent, and scroll zoom hijacks a long page.
 */

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
const MAP_ID_LIGHT = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID_LIGHT ?? "DEMO_MAP_ID";
const MAP_ID_DARK = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID_DARK ?? "DEMO_MAP_ID";

const LOAD_TIMEOUT_MS = 12_000;

export function GooglePropertyLocationMap({
  lat,
  lng,
  radiusMetres = 650,
  label,
}: {
  lat: number;
  lng: number;
  radiusMetres?: number;
  label: string;
}) {
  const { resolvedTheme } = useTheme();
  const containerRef = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<google.maps.Map | null>(null);
  const circleRef = React.useRef<google.maps.Circle | null>(null);
  const [failed, setFailed] = React.useState<string | null>(null);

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

    if (!API_KEY) {
      setFailed("No Google Maps key configured.");
      return;
    }

    let cancelled = false;

    // A missing billing account or a referrer-restricted key fails silently —
    // the promise simply never settles — so the map would sit blank forever.
    const timer = setTimeout(() => {
      if (!cancelled && !mapRef.current) setFailed("Google Maps did not load.");
    }, LOAD_TIMEOUT_MS);

    setOptions({ key: API_KEY, v: "weekly" });

    Promise.all([importLibrary("maps"), importLibrary("core")])
      .then(([{ Map, Circle }]) => {
        if (cancelled || !containerRef.current) return;
        clearTimeout(timer);

        const map = new Map(containerRef.current, {
          center: { lat, lng },
          zoom: 14,
          mapId: resolvedTheme === "dark" ? MAP_ID_DARK : MAP_ID_LIGHT,
          disableDefaultUI: true,
          zoomControl: true,
          // See the component note: each of these is a way to resolve the
          // circle down to a building.
          streetViewControl: false,
          fullscreenControl: false,
          mapTypeControl: false,
          scrollwheel: false,
          clickableIcons: false,
        });

        const circle = new Circle({
          map,
          center: { lat, lng },
          radius: radiusMetres,
          strokeColor: "#4d9b7d",
          strokeOpacity: 0.55,
          strokeWeight: 2,
          fillColor: "#4d9b7d",
          fillOpacity: 0.18,
          clickable: false,
        });

        // Frame the circle rather than trusting a hardcoded zoom, so the area
        // fills the same proportion of the frame at any radius or latitude.
        const bounds = circle.getBounds();
        if (bounds) map.fitBounds(bounds, 24);

        mapRef.current = map;
        circleRef.current = circle;
      })
      .catch(() => {
        if (!cancelled) setFailed("Google Maps failed to load.");
      });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      circleRef.current?.setMap(null);
      circleRef.current = null;
      mapRef.current = null;
    };
    // resolvedTheme is applied by the effect below so a theme change restyles
    // in place instead of rebuilding the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, radiusMetres]);

  React.useEffect(() => {
    mapRef.current?.setOptions({
      mapId: resolvedTheme === "dark" ? MAP_ID_DARK : MAP_ID_LIGHT,
    });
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
          {failed} {label} — the exact address is shared once your booking is confirmed.
        </p>
      </div>
    );
  }

  return (
    <div className="relative aspect-[16/9] overflow-hidden rounded-xl border border-border-subtle">
      <div
        ref={containerRef}
        className="absolute inset-0"
        role="img"
        aria-label={`Map showing the approximate area of ${label}`}
      />
      <p className="pointer-events-none absolute bottom-3 left-4 rounded-full bg-surface/90 px-3 py-1.5 text-body-sm text-fg-muted shadow-e1">
        Approximate area — exact address shared once your booking is confirmed
      </p>
    </div>
  );
}

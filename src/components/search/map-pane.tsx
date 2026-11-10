"use client";

import * as React from "react";
import Link from "next/link";
import * as maplibregl from "maplibre-gl";
import type { Map as MapLibreMap, LngLatBoundsLike } from "maplibre-gl";
import { Layers, Minus, Navigation, Plus, X } from "lucide-react";

import { useTheme } from "@/components/theme-provider";
import { Rating } from "@/components/ui/rating";
import { SafeImage } from "@/components/ui/safe-image";
import type { Property } from "@/lib/data/types";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

// NOTE: maplibre-gl.css is imported from src/app/globals.css, not here.
// See the comment there — importing it from a component silently yields empty
// CSS under this project's Turbopack configuration.

/**
 * Map pane.
 *
 * MapLibre GL with CARTO's free basemap styles — no API key, no billing
 * account, and light/dark variants that follow the app theme. Markers are real
 * DOM nodes rather than canvas symbols so they stay keyboard-focusable and
 * inherit the design tokens.
 *
 * Swap NEXT_PUBLIC_MAP_TILES_* for a MapTiler or Mapbox style URL if the CARTO
 * usage policy becomes a constraint; nothing else here needs to change.
 */

const STYLE_LIGHT =
  process.env.NEXT_PUBLIC_MAP_TILES_LIGHT ??
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

const STYLE_DARK =
  process.env.NEXT_PUBLIC_MAP_TILES_DARK ??
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

/**
 * MapLibre runs its tile parser in a Web Worker and, by default, asks the
 * bundler to resolve that worker's URL. Turbopack does not resolve it, which
 * fails with "Worker failed to load" and leaves the map stuck on its loading
 * state forever. Pointing MapLibre at a copy served from /public sidesteps
 * bundler worker resolution entirely.
 *
 * The file is copied from node_modules by `npm run sync:maplibre` (see
 * package.json) so it can never drift from the installed version.
 */
let workerConfigured = false;
function configureWorker() {
  if (workerConfigured || typeof window === "undefined") return;
  try {
    maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.js");
  } catch {
    // Older builds resolve their own worker; nothing to do.
  }
  workerConfigured = true;
}

/** Hard ceiling on how long we show a spinner before admitting defeat. */
const LOAD_TIMEOUT_MS = 12_000;

export function MapPane({
  properties,
  activeId,
  onActiveChange,
  className,
}: {
  properties: Property[];
  activeId?: string | null;
  onActiveChange?: (id: string | null) => void;
  className?: string;
}) {
  const { resolvedTheme } = useTheme();
  const containerRef = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<MapLibreMap | null>(null);
  const markersRef = React.useRef<Map<string, maplibregl.Marker>>(new Map());

  const [ready, setReady] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [hovered, setHovered] = React.useState<string | null>(null);

  /*
   * Keep the callback out of the map effect's deps so the map is never torn
   * down and rebuilt just because a parent re-rendered. Assigned in an effect
   * rather than during render — writing a ref during render is impure and
   * breaks under concurrent rendering.
   */
  const onActiveRef = React.useRef(onActiveChange);
  React.useEffect(() => {
    onActiveRef.current = onActiveChange;
  }, [onActiveChange]);

  const bounds = React.useMemo<LngLatBoundsLike | null>(() => {
    if (!properties.length) return null;
    const lngs = properties.map((p) => p.lng);
    const lats = properties.map((p) => p.lat);
    return [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ];
  }, [properties]);

  /* ----------------------------------------------------------- init map */
  React.useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    configureWorker();

    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: resolvedTheme === "dark" ? STYLE_DARK : STYLE_LIGHT,
        center: properties[0] ? [properties[0].lng, properties[0].lat] : [3.3947, 6.4541],
        zoom: 11,
        attributionControl: { compact: true },
        // Pitch and rotation add nothing to a price map and make pins harder to read.
        pitchWithRotate: false,
        dragRotate: false,
      });
    } catch (err) {
      console.error("[map] could not construct MapLibre", err);
      // Reporting an external library's construction failure — exactly the
      // case effects exist for.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFailed(true);
      return;
    }

    map.touchZoomRotate.disableRotation();

    /**
     * Readiness is detected from several events, not just `load`. If the style
     * resolves but a sprite or glyph request fails, `load` may never fire even
     * though the basemap is perfectly usable — `idle` catches that case.
     */
    const markReady = () => setReady(true);
    map.on("load", markReady);
    map.on("idle", markReady);

    map.on("error", (e) => {
      // Log every error: a silent map failure is the hardest kind to diagnose.
      console.error("[map]", e?.error?.message ?? e);
    });

    // Last resort. Without this a worker or network failure spins forever.
    const timeout = window.setTimeout(() => {
      if (!map.loaded()) {
        console.error("[map] timed out before the style finished loading");
        setFailed(true);
      }
    }, LOAD_TIMEOUT_MS);

    mapRef.current = map;

    // Captured at setup: by cleanup time markersRef.current may point elsewhere.
    const markers = markersRef.current;

    return () => {
      window.clearTimeout(timeout);
      markers.forEach((m) => m.remove());
      markers.clear();
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
    // Style is swapped separately below; this effect must run exactly once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* --------------------------------------- keep canvas sized to container */
  React.useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (!map || !el) return;
    // Toggling the map pane changes the column width; MapLibre needs telling.
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(el);
    return () => observer.disconnect();
  }, [ready]);

  /* -------------------------------------------------- theme style swap */
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.setStyle(resolvedTheme === "dark" ? STYLE_DARK : STYLE_LIGHT, { diff: false });
  }, [resolvedTheme, ready]);

  /* ----------------------------------------------------------- markers */
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current.clear();

    for (const property of properties) {
      // Teardrop pin rather than a price pill — see the note in
      // google-map-pane.tsx. The two providers must look identical.
      const el = document.createElement("button");
      el.type = "button";
      el.className = "mch-pin-marker";
      el.innerHTML =
        '<svg viewBox="0 0 24 32" width="28" height="37" aria-hidden="true" focusable="false">' +
        '<path d="M12 0C5.4 0 0 5.4 0 12c0 8.4 12 20 12 20s12-11.6 12-20c0-6.6-5.4-12-12-12z" ' +
        'fill="currentColor"/>' +
        '<circle cx="12" cy="12" r="4.5" fill="#fff"/>' +
        "</svg>";
      el.setAttribute(
        "aria-label",
        `${property.title} — ${formatMoney(property.minNightlyMinor, property.currency)} per night`,
      );

      el.addEventListener("click", (e) => {
        e.stopPropagation();
        setSelected(property.id);
        onActiveRef.current?.(property.id);
      });
      // Hover previews, click pins it open. Matches google-map-pane.
      el.addEventListener("mouseenter", () => {
        onActiveRef.current?.(property.id);
        setHovered(property.id);
      });
      el.addEventListener("mouseleave", () => {
        onActiveRef.current?.(null);
        setHovered((h) => (h === property.id ? null : h));
      });
      el.addEventListener("focus", () => setHovered(property.id));
      el.addEventListener("blur", () => setHovered((h) => (h === property.id ? null : h)));

      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([property.lng, property.lat])
        .addTo(map);

      markersRef.current.set(property.id, marker);
    }

    if (bounds) {
      map.fitBounds(bounds, {
        padding: { top: 72, bottom: 96, left: 56, right: 56 },
        maxZoom: 14,
        duration: 0,
      });
    }
  }, [properties, ready, bounds]);

  /* --------------------------------------------- highlight active marker */
  React.useEffect(() => {
    markersRef.current.forEach((marker, id) => {
      const el = marker.getElement();
      const isActive = id === activeId || id === selected || id === hovered;
      el.classList.toggle("is-active", isActive);
      // Raise the active pin above its neighbours so it is never clipped.
      el.parentElement?.style.setProperty("z-index", isActive ? "10" : "1");
    });
  }, [activeId, selected, hovered]);

  // A pinned selection wins over a transient hover.
  const previewId = selected ?? hovered;
  const selectedProperty = properties.find((p) => p.id === previewId) ?? null;

  const zoomBy = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ zoom: map.getZoom() + delta, duration: 200 });
  };

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border border-border-subtle bg-bg-muted",
        className,
      )}
      role="region"
      aria-label={`Map showing ${properties.length} properties`}
    >
      <div ref={containerRef} className="absolute inset-0" />

      {!ready && !failed && (
        <div className="absolute inset-0 flex items-center justify-center bg-bg-muted">
          <span className="flex items-center gap-2.5 text-body-sm text-fg-muted">
            <span
              className="size-4 animate-spin rounded-full border-2 border-border border-t-brand"
              aria-hidden
            />
            Loading map…
          </span>
        </div>
      )}

      {failed && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-bg-muted px-6 text-center">
          <Layers className="size-6 text-fg-subtle" aria-hidden />
          <p className="text-body text-fg">The map couldn&apos;t load</p>
          <p className="max-w-xs text-body-sm text-fg-muted">
            Your results are unaffected — they&apos;re listed in full alongside. Check the browser
            console for the underlying error.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md border border-border bg-surface px-3.5 py-2 text-body-sm font-medium text-fg transition-colors hover:bg-bg-subtle"
          >
            Reload the page
          </button>
        </div>
      )}

      {/* ------------------------------------------------------- controls */}
      {ready && (
        <div className="absolute right-3 top-3 z-10 flex flex-col gap-1 rounded-lg border border-border bg-surface p-1 shadow-e2">
          <button
            type="button"
            onClick={() => zoomBy(1)}
            className="flex size-9 items-center justify-center rounded-md text-fg transition-colors hover:bg-bg-muted"
            aria-label="Zoom in"
          >
            <Plus className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(-1)}
            className="flex size-9 items-center justify-center rounded-md text-fg transition-colors hover:bg-bg-muted"
            aria-label="Zoom out"
          >
            <Minus className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => {
              if (bounds) {
                mapRef.current?.fitBounds(bounds, {
                  padding: { top: 72, bottom: 96, left: 56, right: 56 },
                  maxZoom: 14,
                });
              }
            }}
            className="flex size-9 items-center justify-center rounded-md text-fg transition-colors hover:bg-bg-muted"
            aria-label="Fit all results on the map"
          >
            <Navigation className="size-4" aria-hidden />
          </button>
        </div>
      )}

      <p className="pointer-events-none absolute bottom-2 left-3 z-10 rounded-full bg-surface/85 px-2.5 py-1 text-caption text-fg-muted backdrop-blur-sm">
        Approximate locations — exact address shared after booking
      </p>

      {/* --------------------------------------------------- selected card */}
      {selectedProperty && (
        <div className="absolute inset-x-3 bottom-10 z-20 animate-fade-up sm:left-3 sm:right-auto sm:w-80">
          <article className="relative flex gap-3 rounded-xl border border-border bg-surface p-2.5 shadow-e4">
            <div className="relative size-24 shrink-0 overflow-hidden rounded-lg bg-bg-muted">
              {selectedProperty.photos[0] && (
                <SafeImage
                  src={selectedProperty.photos[0].url}
                  alt=""
                  fill
                  sizes="96px"
                  className="object-cover"
                  wrapperClassName="absolute inset-0"
                />
              )}
            </div>
            <div className="min-w-0 flex-1 pr-6">
              <h3 className="line-clamp-2 text-body font-semibold text-fg">
                <Link href={`/rooms/${selectedProperty.slug}`} className="after:absolute after:inset-0">
                  {selectedProperty.title}
                </Link>
              </h3>
              <p className="mt-0.5 truncate text-body-sm text-fg-muted">
                {selectedProperty.neighbourhood ?? selectedProperty.city}
              </p>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <Rating
                  value={selectedProperty.ratingAvg}
                  count={selectedProperty.ratingCount}
                  size="sm"
                  showCount={false}
                />
                <p className="text-body-sm font-semibold text-fg tnum">
                  {formatMoney(selectedProperty.minNightlyMinor, selectedProperty.currency)}
                  <span className="font-normal text-fg-muted"> / night</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelected(null);
                onActiveChange?.(null);
              }}
              className="absolute right-1.5 top-1.5 z-10 rounded-full bg-surface/90 p-1.5 text-fg-muted transition-colors hover:bg-bg-muted hover:text-fg"
              aria-label="Close preview"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </article>
        </div>
      )}

      {properties.length === 0 && ready && (
        <p className="absolute inset-0 z-10 flex items-center justify-center text-body text-fg-muted">
          No properties to plot
        </p>
      )}
    </div>
  );
}

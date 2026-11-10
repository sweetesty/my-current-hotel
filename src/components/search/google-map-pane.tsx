"use client";

import * as React from "react";
import Link from "next/link";
import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import { Layers, Minus, Navigation, Plus, X } from "lucide-react";

import { useTheme } from "@/components/theme-provider";
import { Rating } from "@/components/ui/rating";
import { SafeImage } from "@/components/ui/safe-image";
import type { Property } from "@/lib/data/types";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Google Maps pane.
 *
 * Same props as MapPane, so the two are interchangeable behind
 * `components/search/map.tsx`.
 *
 * Markers are AdvancedMarkerElement with real DOM content rather than canvas
 * symbols, which keeps them keyboard-focusable and lets them inherit the design
 * tokens — a price pin that ignores dark mode looks pasted on.
 */

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";

/**
 * Map IDs are required for Advanced Markers. These are Google's own demo IDs,
 * which work without configuration but carry Google's default styling. Create
 * your own in Cloud Console → Map Management to control the look, then set
 * NEXT_PUBLIC_GOOGLE_MAP_ID_LIGHT / _DARK.
 */
const MAP_ID_LIGHT = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID_LIGHT ?? "DEMO_MAP_ID";
const MAP_ID_DARK = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID_DARK ?? "DEMO_MAP_ID";

const LOAD_TIMEOUT_MS = 12_000;

/**
 * Pin colours, as literals.
 *
 * CSS custom properties cannot be used here: AdvancedMarkerElement renders its
 * content inside a shadow root, so a global class never matches it. See the
 * note where the marker element is built.
 *
 * A DEEPER, more saturated green than the brand token. The lighter brand green
 * sat in the same tonal range as Google's park and nature fills, so pins read
 * as part of the basemap rather than as our markers.
 */
const PIN_COLOR = "#1d5c42";
const PIN_COLOR_ACTIVE = "#12211b";

function PIN_SVG(color: string) {
  return (
    '<svg viewBox="0 0 24 32" width="30" height="40" aria-hidden="true" focusable="false" ' +
    'style="display:block;filter:drop-shadow(0 2px 3px rgba(0,0,0,.4))">' +
    '<path d="M12 0C5.4 0 0 5.4 0 12c0 8.4 12 20 12 20s12-11.6 12-20c0-6.6-5.4-12-12-12z" fill="' +
    color +
    '"/><circle cx="12" cy="12" r="4.5" fill="#ffffff"/></svg>'
  );
}

export function GoogleMapPane({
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
  const mapRef = React.useRef<google.maps.Map | null>(null);
  const markersRef = React.useRef<Map<string, google.maps.marker.AdvancedMarkerElement>>(new Map());

  const [ready, setReady] = React.useState(false);
  const [failed, setFailed] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [hovered, setHovered] = React.useState<string | null>(null);

  const onActiveRef = React.useRef(onActiveChange);
  React.useEffect(() => {
    onActiveRef.current = onActiveChange;
  }, [onActiveChange]);

  /* ----------------------------------------------------------- init map */
  React.useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    if (!API_KEY) {
      setFailed("No Google Maps API key configured.");
      return;
    }

    let cancelled = false;

    const timeout = window.setTimeout(() => {
      if (!cancelled && !mapRef.current) {
        setFailed("The map took too long to load.");
      }
    }, LOAD_TIMEOUT_MS);

    // v2 of the loader is function-based: configure once, then import the
    // libraries you actually need. The first importLibrary call triggers the
    // script load, so nothing is fetched on pages without a map.
    setOptions({ key: API_KEY, v: "weekly" });

    importLibrary("maps")
      .then(({ Map }) => {
        if (cancelled || !containerRef.current) return;

        const map = new Map(containerRef.current, {
          center: properties[0]
            ? { lat: properties[0].lat, lng: properties[0].lng }
            : { lat: 6.4541, lng: 3.3947 },
          zoom: 11,
          mapId: resolvedTheme === "dark" ? MAP_ID_DARK : MAP_ID_LIGHT,
          // Google's default chrome competes with our own controls and the
          // price pins. We draw the few controls that matter ourselves.
          disableDefaultUI: true,
          clickableIcons: false,
          gestureHandling: "greedy",
        });

        mapRef.current = map;
        window.clearTimeout(timeout);
        setReady(true);
      })
      .catch((err: unknown) => {
        window.clearTimeout(timeout);
        const message = err instanceof Error ? err.message : String(err);
        console.error("[map] Google Maps failed to load:", message);

        // The two failures worth naming, because they are the common ones and
        // both are fixed in Cloud Console rather than in code.
        setFailed(
          /RefererNotAllowed/i.test(message)
            ? "This domain isn't on the key's allowed referrer list."
            : /ApiNotActivated|BillingNotEnabled/i.test(message)
              ? "Maps JavaScript API isn't enabled, or billing isn't set up."
              : "The map couldn't load.",
        );
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      markersRef.current.forEach((m) => (m.map = null));
      markersRef.current.clear();
      mapRef.current = null;
      setReady(false);
    };
    // Theme is handled by a separate effect; this must run exactly once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ----------------------------------------------------------- markers */
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;

    let cancelled = false;

    importLibrary("marker").then(({ AdvancedMarkerElement }) => {
      if (cancelled) return;

      markersRef.current.forEach((m) => (m.map = null));
      markersRef.current.clear();

      const bounds = new google.maps.LatLngBounds();

      for (const property of properties) {
        /**
         * A teardrop pin, not a price pill.
         *
         * Price labels are wide, so at any useful zoom they overlap each other
         * and the map underneath — a dozen of them hide the streets a guest is
         * using to judge the location, which is the only reason the map is
         * there. The price is already on the result card beside it.
         *
         * Inline SVG rather than an icon font or image: it scales crisply,
         * inherits currentColor for the active state, and adds no request.
         */
        /**
         * A teardrop pin, not a price pill. Price labels are wide: at any
         * useful zoom a dozen overlap each other and cover the streets a guest
         * is using to judge the location. The price is on the card beside the
         * map already.
         *
         * Styled INLINE, deliberately. AdvancedMarkerElement puts its content
         * inside a shadow root, so a class in globals.css does not reach it —
         * only inherited properties cross that boundary. A class-based pin
         * renders shape-but-no-colour, which is how this first shipped.
         */
        const el = document.createElement("button");
        el.type = "button";
        el.style.cssText =
          "padding:0;border:0;background:none;line-height:0;cursor:pointer;" +
          // Anchor the POINT of the teardrop on the coordinate, not its centre.
          "transform:translateY(-50%);transform-origin:bottom center;" +
          "transition:transform 150ms cubic-bezier(.2,.8,.2,1);";
        el.innerHTML = PIN_SVG(PIN_COLOR);
        el.dataset.pin = "idle";
        el.setAttribute(
          "aria-label",
          `${property.title} — ${formatMoney(property.minNightlyMinor, property.currency)} per night`,
        );

        el.addEventListener("click", (e) => {
          e.stopPropagation();
          setSelected(property.id);
          onActiveRef.current?.(property.id);
        });
        // Hovering previews the property without committing to it; clicking
        // pins the card open so it survives the pointer leaving. A hover that
        // only highlighted the list row made the pins feel inert on desktop.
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

        const marker = new AdvancedMarkerElement({
          map,
          position: { lat: property.lat, lng: property.lng },
          content: el,
        });

        markersRef.current.set(property.id, marker);
        bounds.extend({ lat: property.lat, lng: property.lng });
      }

      if (properties.length === 1) {
        map.setCenter(bounds.getCenter());
        map.setZoom(14);
      } else if (properties.length > 1) {
        map.fitBounds(bounds, { top: 72, bottom: 96, left: 56, right: 56 });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [properties, ready]);

  /* ------------------------------------------- highlight active marker */
  React.useEffect(() => {
    markersRef.current.forEach((marker, id) => {
      const el = marker.content as HTMLElement | null;
      if (!el) return;
      const isActive = id === activeId || id === selected || id === hovered;

      // Inline, not a class: see the note where the element is built.
      if (el.dataset.pin !== (isActive ? "active" : "idle")) {
        el.innerHTML = PIN_SVG(isActive ? PIN_COLOR_ACTIVE : PIN_COLOR);
        el.dataset.pin = isActive ? "active" : "idle";
      }
      el.style.transform = isActive
        ? "translateY(-50%) scale(1.25)"
        : "translateY(-50%)";

      // Raise the active pin so it is never clipped by a neighbour.
      marker.zIndex = isActive ? 10 : 1;
    });
  }, [activeId, selected, hovered]);

  /* ------------------------------------------------------ theme switch */
  React.useEffect(() => {
    // A Map's mapId cannot be changed after construction, so the whole map is
    // re-created on a theme switch. Cheap enough — it happens on user action.
    const map = mapRef.current;
    if (!map || !ready) return;
    map.setOptions({ mapId: resolvedTheme === "dark" ? MAP_ID_DARK : MAP_ID_LIGHT });
  }, [resolvedTheme, ready]);

  // A pinned selection wins over a transient hover, so moving the pointer
  // away from a card you clicked does not swap it out from under you.
  const previewId = selected ?? hovered;
  const selectedProperty = properties.find((p) => p.id === previewId) ?? null;

  const zoomBy = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.setZoom((map.getZoom() ?? 11) + delta);
  };

  const fitAll = () => {
    const map = mapRef.current;
    if (!map || !properties.length) return;
    const bounds = new google.maps.LatLngBounds();
    for (const p of properties) bounds.extend({ lat: p.lat, lng: p.lng });
    map.fitBounds(bounds, { top: 72, bottom: 96, left: 56, right: 56 });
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
          <p className="text-body text-fg">{failed}</p>
          <p className="max-w-xs text-body-sm text-fg-muted">
            Your results are unaffected — they&apos;re listed in full alongside.
          </p>
        </div>
      )}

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
            onClick={fitAll}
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
                <Link
                  href={`/rooms/${selectedProperty.slug}`}
                  className="after:absolute after:inset-0"
                >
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
    </div>
  );
}

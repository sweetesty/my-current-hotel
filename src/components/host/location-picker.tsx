"use client";

import * as React from "react";
import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import { Crosshair, LocateFixed, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { useTheme } from "@/components/theme-provider";

/**
 * Where the property actually is, placed on a real map.
 *
 * The onboarding step drew a grey grid with a dot in the middle and asked the
 * host to "confirm the pin" — the dot never moved, the grid was not a map of
 * anywhere, and the only way to correct a location was to type latitude and
 * longitude into two number boxes. A host has no reason to know their
 * coordinates, so in practice every listing kept whatever the form defaulted
 * to, and the guest-facing map pointed at it.
 *
 * This is the guest's arrival point: the circle on the listing page is drawn
 * around it, and it is the destination a guest navigates to. Getting it wrong
 * is the most expensive small mistake in the whole flow.
 *
 * Three ways to set it, because each fails differently:
 *   * geocode the address the host has already typed — fastest, but wrong for
 *     unaddressed or newly built places, which is common here
 *   * the browser's location — exact when the host is standing there
 *   * drag the pin — the fallback that always works
 *
 * Unlike the guest-facing map this one shows a PIN rather than a circle. The
 * host is being asked for a precise point; blurring it here would make the
 * question unanswerable. The blurring happens on the guest side, where it
 * belongs.
 */

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
const MAP_ID_LIGHT = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID_LIGHT ?? "DEMO_MAP_ID";
const MAP_ID_DARK = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID_DARK ?? "DEMO_MAP_ID";
const LOAD_TIMEOUT_MS = 12_000;

export type PickedPlace = {
  lat: number;
  lng: number;
  /** Set only when the move came from a geocode, so callers can fill fields. */
  address?: {
    line1?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    countryCode?: string;
  };
};

export function LocationPicker({
  lat,
  lng,
  /** The address as typed so far — what "Find my address" searches for. */
  addressQuery,
  onChange,
}: {
  lat: number;
  lng: number;
  addressQuery: string;
  onChange: (place: PickedPlace) => void;
}) {
  const { resolvedTheme } = useTheme();

  const containerRef = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<google.maps.Map | null>(null);
  const markerRef = React.useRef<google.maps.Marker | null>(null);
  const geocoderRef = React.useRef<google.maps.Geocoder | null>(null);

  const [failed, setFailed] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<null | "address" | "device">(null);
  const [note, setNote] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState("");

  /**
   * The callback is held in a ref so the map effect does not depend on it.
   *
   * The parent re-creates `onChange` on every keystroke in the address
   * fields. In the dependency array that would tear down and rebuild the map
   * mid-type — losing the viewport and, briefly, the pin.
   */
  const onChangeRef = React.useRef(onChange);
  React.useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  /* ----------------------------------------------------------- the map -- */
  React.useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    if (!API_KEY) {
      setFailed("No map key is configured, so the pin has to be typed in.");
      return;
    }

    let cancelled = false;

    // A key with no billing account never settles its promise, so without
    // this the host would sit looking at an empty box with no explanation.
    const timer = setTimeout(() => {
      if (!cancelled && !mapRef.current) setFailed("The map did not load.");
    }, LOAD_TIMEOUT_MS);

    setOptions({ key: API_KEY, v: "weekly" });

    Promise.all([importLibrary("maps"), importLibrary("marker"), importLibrary("geocoding")])
      .then(([{ Map }, { Marker }, { Geocoder }]) => {
        if (cancelled || !containerRef.current) return;
        clearTimeout(timer);

        const start = { lat: lat || 6.4281, lng: lng || 3.4219 };

        const map = new Map(containerRef.current, {
          center: start,
          zoom: lat || lng ? 16 : 11,
          mapId: resolvedTheme === "dark" ? MAP_ID_DARK : MAP_ID_LIGHT,
          disableDefaultUI: true,
          zoomControl: true,
          // The host IS being asked to pinpoint a building, so unlike the
          // guest map these stay on: street view and satellite are how you
          // recognise your own gate.
          streetViewControl: true,
          mapTypeControl: true,
          fullscreenControl: true,
        });

        const marker = new Marker({
          map,
          position: start,
          draggable: true,
          title: "Drag to the entrance guests should arrive at",
        });

        marker.addListener("dragend", () => {
          const p = marker.getPosition();
          if (!p) return;
          onChangeRef.current({ lat: p.lat(), lng: p.lng() });
          setNote("Pin moved.");
        });

        // Clicking the map moves the pin too — dragging a 20px marker on a
        // phone is harder than tapping where you mean.
        map.addListener("click", (e: google.maps.MapMouseEvent) => {
          if (!e.latLng) return;
          marker.setPosition(e.latLng);
          onChangeRef.current({ lat: e.latLng.lat(), lng: e.latLng.lng() });
          setNote("Pin moved.");
        });

        mapRef.current = map;
        markerRef.current = marker;
        geocoderRef.current = new Geocoder();
      })
      .catch(() => {
        if (!cancelled) setFailed("The map failed to load.");
      });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      markerRef.current?.setMap(null);
      markerRef.current = null;
      mapRef.current = null;
    };
    // Built once. Coordinate changes are applied by the effect below rather
    // than by rebuilding, so typing a latitude does not reset the viewport.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Follow coordinates changed from outside — the number fields, or a geocode. */
  React.useEffect(() => {
    if (!markerRef.current || !mapRef.current) return;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const current = markerRef.current.getPosition();
    if (current && Math.abs(current.lat() - lat) < 1e-7 && Math.abs(current.lng() - lng) < 1e-7) {
      return;
    }

    markerRef.current.setPosition({ lat, lng });
    mapRef.current.panTo({ lat, lng });
  }, [lat, lng]);

  React.useEffect(() => {
    mapRef.current?.setOptions({
      mapId: resolvedTheme === "dark" ? MAP_ID_DARK : MAP_ID_LIGHT,
    });
  }, [resolvedTheme]);

  /* -------------------------------------------------------- geocoding -- */

  /** Google's address_components → the fields this form holds. */
  function readComponents(
    components: google.maps.GeocoderAddressComponent[],
  ): PickedPlace["address"] {
    const find = (type: string) =>
      components.find((c) => c.types.includes(type));

    const streetNumber = find("street_number")?.long_name;
    const route = find("route")?.long_name;

    return {
      line1: [streetNumber, route].filter(Boolean).join(" ") || undefined,
      city:
        find("locality")?.long_name ??
        find("postal_town")?.long_name ??
        find("administrative_area_level_2")?.long_name,
      state: find("administrative_area_level_1")?.long_name,
      postalCode: find("postal_code")?.long_name,
      countryCode: find("country")?.short_name,
    };
  }

  async function geocode(query: string) {
    if (!geocoderRef.current || !query.trim()) return;

    setBusy("address");
    setNote(null);

    try {
      const { results } = await geocoderRef.current.geocode({ address: query });
      const best = results?.[0];

      if (!best) {
        setNote("No match for that address. Drag the pin instead.");
        return;
      }

      const place = best.geometry.location;
      onChangeRef.current({
        lat: place.lat(),
        lng: place.lng(),
        address: readComponents(best.address_components ?? []),
      });

      mapRef.current?.setZoom(17);

      /**
       * How exact the match is, said plainly.
       *
       * ROOFTOP means Google found the building. APPROXIMATE often means it
       * found the street, the district, or the city centre — which looks
       * identical on screen and is the way a pin ends up a kilometre out.
       */
      const precision = best.geometry.location_type;
      setNote(
        precision === "ROOFTOP"
          ? `Found: ${best.formatted_address}`
          : `Closest match: ${best.formatted_address}. This is approximate — check the pin is on your building.`,
      );
    } catch {
      setNote("That address could not be looked up. Drag the pin instead.");
    } finally {
      setBusy(null);
    }
  }

  function useDeviceLocation() {
    if (!("geolocation" in navigator)) {
      setNote("This browser cannot share a location.");
      return;
    }

    setBusy("device");
    setNote(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onChangeRef.current({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        mapRef.current?.setZoom(18);
        setBusy(null);
        setNote("Pin set to where you are now.");
      },
      (error) => {
        setBusy(null);
        setNote(
          error.code === error.PERMISSION_DENIED
            ? "Location permission was refused, so the pin is unchanged."
            : "Your location could not be read. Drag the pin instead.",
        );
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  /* ------------------------------------------------------------- view -- */

  if (failed) {
    return (
      <div className="rounded-lg border border-border bg-bg-subtle p-4">
        <p className="text-body-sm text-fg-muted">{failed}</p>
        <p className="mt-1 text-body-sm text-fg-subtle tnum">
          Current pin: {lat?.toFixed(5)}, {lng?.toFixed(5)}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              // Enter inside a wizard would otherwise submit the step.
              e.preventDefault();
              void geocode(search || addressQuery);
            }
          }}
          placeholder="Search an address or landmark"
          aria-label="Search for the property's address"
        />
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => void geocode(search || addressQuery)}
            disabled={busy !== null}
            leadingIcon={<Search aria-hidden />}
          >
            {busy === "address" ? "Finding…" : "Find"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={useDeviceLocation}
            disabled={busy !== null}
            leadingIcon={<LocateFixed aria-hidden />}
          >
            {busy === "device" ? "Locating…" : "I'm here"}
          </Button>
        </div>
      </div>

      <div className="relative aspect-[16/10] overflow-hidden rounded-lg border border-border">
        <div ref={containerRef} className="absolute inset-0" />
        <p className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-surface/90 px-3 py-1.5 text-body-sm text-fg-muted shadow-e1 tnum">
          {Number.isFinite(lat) ? lat.toFixed(5) : "—"},{" "}
          {Number.isFinite(lng) ? lng.toFixed(5) : "—"}
        </p>
      </div>

      <p className="flex items-start gap-2 text-body-sm text-fg-muted">
        <Crosshair className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        Drag the pin, or tap the map, to the entrance guests should arrive at. Guests see only an
        approximate circle around this point until their booking is confirmed.
      </p>

      {note && <p className="text-body-sm text-fg">{note}</p>}
    </div>
  );
}

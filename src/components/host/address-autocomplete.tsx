"use client";

import * as React from "react";
import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import { MapPin } from "lucide-react";

import { Input } from "@/components/ui/form";

/**
 * The street address field, with Google's suggestions behind it.
 *
 * It was a plain text input. A host typed "Wuse" and got nothing back — no
 * completion, no coordinates — so the address was whatever they happened to
 * type and the map pin stayed wherever it had defaulted to. Two separate
 * problems for a guest: an address a driver may not find, and a pin that is
 * not the building.
 *
 * Picking a suggestion fills the city, state and postcode as well, and —
 * the part that actually matters — sets the pin from the place's own
 * geometry rather than asking the host to drag it.
 *
 * TYPED TEXT IS STILL KEPT. Plenty of Nigerian addresses are not in Google's
 * index, and a field that only accepts what Google recognises would refuse
 * perfectly real places. The suggestions are an accelerator, never a gate.
 */

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";

export type ResolvedAddress = {
  addressLine1: string;
  city?: string;
  state?: string;
  postalCode?: string;
  countryCode?: string;
  lat?: number;
  lng?: number;
};

export function AddressAutocomplete({
  value,
  onChange,
  onResolved,
  countryCode,
}: {
  value: string;
  /** Every keystroke, so typing works with or without Google. */
  onChange: (value: string) => void;
  /** A suggestion was chosen: address parts and the pin. */
  onResolved: (address: ResolvedAddress) => void;
  /** Biases and restricts results, so a Lagos host is not offered Lagos, Portugal. */
  countryCode?: string;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [status, setStatus] = React.useState<"idle" | "ready" | "unavailable">("idle");

  /**
   * Held in a ref so the effect below does not depend on it.
   *
   * The parent re-creates this callback on every keystroke; in the dependency
   * array that would tear down and rebuild the autocomplete mid-type.
   */
  const onResolvedRef = React.useRef(onResolved);
  React.useEffect(() => {
    onResolvedRef.current = onResolved;
  }, [onResolved]);

  React.useEffect(() => {
    if (!API_KEY || !inputRef.current) {
      setStatus("unavailable");
      return;
    }

    let cancelled = false;
    let autocomplete: google.maps.places.Autocomplete | undefined;

    setOptions({ key: API_KEY, v: "weekly" });

    importLibrary("places")
      .then(({ Autocomplete }) => {
        if (cancelled || !inputRef.current) return;

        autocomplete = new Autocomplete(inputRef.current, {
          // Only what we actually read. Each extra field is billed.
          fields: ["address_components", "geometry", "formatted_address", "name"],
          types: ["geocode", "establishment"],
          ...(countryCode
            ? { componentRestrictions: { country: countryCode.toLowerCase() } }
            : {}),
        });

        autocomplete.addListener("place_changed", () => {
          const place = autocomplete?.getPlace();
          if (!place) return;

          const components = place.address_components ?? [];
          const find = (type: string) => components.find((c) => c.types.includes(type));

          const streetNumber = find("street_number")?.long_name;
          const route = find("route")?.long_name;

          /**
           * A named place keeps its name.
           *
           * "Transcorp Hilton" is more useful to a driver than the street it
           * sits on, and a host who searched for it meant it.
           */
          const line1 =
            [streetNumber, route].filter(Boolean).join(" ") ||
            place.name ||
            place.formatted_address ||
            "";

          onResolvedRef.current({
            addressLine1: line1,
            city:
              find("locality")?.long_name ??
              find("postal_town")?.long_name ??
              find("administrative_area_level_2")?.long_name,
            state: find("administrative_area_level_1")?.long_name,
            postalCode: find("postal_code")?.long_name,
            countryCode: find("country")?.short_name,
            lat: place.geometry?.location?.lat(),
            lng: place.geometry?.location?.lng(),
          });
        });

        setStatus("ready");
      })
      .catch(() => {
        /**
         * Places may not be enabled on the key even when Maps is.
         *
         * They are separate products in Google Cloud, so a key that renders
         * the map fine can still refuse this. Falling back to a plain field
         * keeps the form usable instead of leaving a dead input.
         */
        if (!cancelled) setStatus("unavailable");
      });

    return () => {
      cancelled = true;
      if (autocomplete) google.maps.event.clearInstanceListeners(autocomplete);
    };
  }, [countryCode]);

  return (
    <>
      <Input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        placeholder="Start typing — pick your address from the list"
        leadingIcon={<MapPin aria-hidden />}
      />
      {status === "unavailable" && (
        <p className="mt-1 text-body-sm text-fg-subtle">
          Address suggestions are unavailable. Type the address in full, then place the pin on the
          map below.
        </p>
      )}
    </>
  );
}

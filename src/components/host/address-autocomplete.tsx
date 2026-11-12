"use client";

import * as React from "react";
import { MapPin } from "lucide-react";

import { Input } from "@/components/ui/form";

/**
 * The street address field, with suggestions behind it.
 *
 * It was a plain text box: a host typed "Wuse", got nothing back, and the
 * address became whatever they happened to type while the map pin stayed
 * wherever it had defaulted to. Two problems for a guest — an address a
 * driver may not find, and a pin that is not the building.
 *
 * NOT GOOGLE. The first version of this used Places, which returns
 * "legacy API not enabled" on this project, and Geocoding returns
 * REQUEST_DENIED because the Cloud project has no billing. Those are console
 * settings nobody here can change, and an address form that waits on a credit
 * card is not an address form. /api/geo/search proxies OpenStreetMap instead:
 * free, keyless, and working today.
 *
 * TYPED TEXT STILL WINS. Plenty of real Nigerian addresses are not in any
 * index, and a field that only accepts recognised results would refuse
 * perfectly real places. Choosing a suggestion fills the city, state and pin;
 * ignoring them costs nothing.
 */

type Suggestion = {
  label: string;
  addressLine1: string;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  countryCode: string | null;
  lat: number;
  lng: number;
  /** The area was matched, not the address as typed. */
  approximate?: boolean;
};

export function AddressAutocomplete({
  value,
  onChange,
  onResolved,
  countryCode,
}: {
  value: string;
  onChange: (value: string) => void;
  onResolved: (suggestion: Suggestion) => void;
  countryCode?: string;
}) {
  const [suggestions, setSuggestions] = React.useState<Suggestion[]>([]);
  const [open, setOpen] = React.useState(false);
  const [searching, setSearching] = React.useState(false);

  /** Suppresses the search that would otherwise fire on the text we just set. */
  const justChose = React.useRef(false);

  React.useEffect(() => {
    if (justChose.current) {
      justChose.current = false;
      return;
    }

    const q = value.trim();
    if (q.length < 3) {
      setSuggestions([]);
      return;
    }

    /**
     * Debounced, and deliberately not short.
     *
     * The upstream service asks for no more than a request a second. 400ms
     * after the last keystroke is well within that for one person typing and
     * still feels immediate.
     */
    const timer = setTimeout(() => {
      const controller = new AbortController();
      setSearching(true);

      fetch(
        `/api/geo/search?q=${encodeURIComponent(q)}${countryCode ? `&country=${countryCode}` : ""}`,
        { signal: controller.signal },
      )
        .then((r) => r.json())
        .then((data) => {
          setSuggestions(data.results ?? []);
          setOpen((data.results ?? []).length > 0);
        })
        .catch(() => setSuggestions([]))
        .finally(() => setSearching(false));

      return () => controller.abort();
    }, 400);

    return () => clearTimeout(timer);
  }, [value, countryCode]);

  function choose(suggestion: Suggestion) {
    justChose.current = true;
    /**
     * An area match must not overwrite the street the host typed.
     *
     * "10 Kayes Street Wuse Wupa" is not in OpenStreetMap; "Wuse Wupa" is.
     * Replacing the line with "Wuse Wupa" would throw away the house number
     * and street — the only part a driver actually needs — in exchange for a
     * pin. Take the pin, the city and the state; leave their words alone.
     */
    onChange(suggestion.approximate ? value : suggestion.addressLine1);
    onResolved(
      suggestion.approximate ? { ...suggestion, addressLine1: value } : suggestion,
    );
    setOpen(false);
    setSuggestions([]);
  }

  return (
    <div className="relative">
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => suggestions.length > 0 && setOpen(true)}
        /**
         * Closed on a delay, not immediately.
         *
         * Blur fires before the click on a suggestion lands, so closing at
         * once makes the list impossible to use with a mouse — the same shape
         * of bug as the destination picker, where tapping a result did
         * nothing because the panel had already gone.
         */
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        autoComplete="off"
        placeholder="Start typing, then pick your address"
        leadingIcon={<MapPin aria-hidden />}
      />

      {searching && value.trim().length >= 3 && !open && (
        <p className="mt-1 text-body-sm text-fg-subtle">Searching…</p>
      )}

      {open && suggestions.length > 0 && (
        <ul className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto overscroll-contain rounded-lg border border-border bg-surface-overlay shadow-e3">
          {suggestions.map((suggestion) => (
            <li key={`${suggestion.lat},${suggestion.lng}`}>
              <button
                type="button"
                // Mouse down beats blur, so the choice registers.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(suggestion)}
                className="flex w-full items-start gap-2 px-3 py-2.5 text-left transition-colors hover:bg-bg-subtle"
              >
                <MapPin className="mt-0.5 size-3.5 shrink-0 text-fg-subtle" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-body-sm text-fg">{suggestion.label}</span>
                  {suggestion.approximate && (
                    <span className="block text-body-sm text-fg-subtle">
                      Area only — keeps what you typed, sets the map pin
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-1 text-body-sm text-fg-subtle">
        Not listed? Type it in full — then drop the pin on the map below.
      </p>
    </div>
  );
}

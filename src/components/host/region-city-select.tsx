"use client";

import * as React from "react";

import { Field, Input, Select } from "@/components/ui/form";

/**
 * State and city, as dropdowns that follow the country.
 *
 * They were two free-text boxes, which is how one place becomes three
 * spellings and splits the search index. Now choosing a country loads its
 * states, and choosing a state loads its cities.
 *
 * FREE TEXT SURVIVES WHERE THE DATA RUNS OUT. The dataset's city coverage is
 * uneven — some states have hundreds of entries, some none — and a dropdown
 * that silently omits somebody's town stops them listing their property at
 * all. Where there is no list, the field is an ordinary input and says so.
 */

type StateOption = { code: string; name: string };

export function RegionCitySelect({
  countryCode,
  state,
  city,
  onStateChange,
  onCityChange,
}: {
  countryCode: string | undefined;
  state: string;
  city: string;
  onStateChange: (state: string) => void;
  onCityChange: (city: string) => void;
}) {
  const [states, setStates] = React.useState<StateOption[]>([]);
  const [cities, setCities] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(false);

  /* ------------------------------------------------------------ states -- */
  React.useEffect(() => {
    if (!countryCode) {
      setStates([]);
      return;
    }

    let cancelled = false;
    setLoading(true);

    fetch(`/api/geo?country=${countryCode}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        setStates(data.states ?? []);
      })
      .catch(() => {
        // A failed lookup must not block the form; the field degrades to text.
        if (!cancelled) setStates([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [countryCode]);

  /* ------------------------------------------------------------ cities -- */
  const selectedState = states.find((s) => s.name === state);

  /**
   * Reconcile a state name that came from the map with the list's own name.
   *
   * The geocoder answers "Federal Capital Territory"; this list calls it
   * "Abuja Federal Capital Territory". Both are right and they are not equal,
   * so picking an address set a state the dropdown could not show and it went
   * blank — the host then has to choose it again, which is exactly the work
   * the autocomplete was added to remove.
   *
   * Matched on containment either way, which covers the common disagreement
   * (one name is the other plus a qualifier) without pretending to be a
   * general-purpose matcher. No match leaves it alone: a wrong state silently
   * chosen is worse than an empty one.
   */
  React.useEffect(() => {
    if (!state || selectedState || states.length === 0) return;

    const needle = state.toLowerCase();
    const found = states.find((s) => {
      const hay = s.name.toLowerCase();
      return hay === needle || hay.includes(needle) || needle.includes(hay);
    });

    if (found && found.name !== state) onStateChange(found.name);
  }, [state, selectedState, states, onStateChange]);

  React.useEffect(() => {
    if (!countryCode || !selectedState) {
      setCities([]);
      return;
    }

    let cancelled = false;

    fetch(`/api/geo?country=${countryCode}&state=${selectedState.code}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        setCities(data.cities ?? []);
      })
      .catch(() => {
        if (!cancelled) setCities([]);
      });

    return () => {
      cancelled = true;
    };
  }, [countryCode, selectedState]);

  return (
    <>
      <Field
        label="State or region"
        htmlFor="state"
        required
        hint={loading ? "Loading…" : undefined}
      >
        {states.length > 0 ? (
          <Select
            value={state}
            onChange={(e) => {
              onStateChange(e.target.value);
              /**
               * The city is cleared, deliberately.
               *
               * Keeping it would leave "Ikeja, Kano" standing — a city that
               * does not exist in the newly chosen state, and one nobody
               * would think to correct because it is still sitting there.
               */
              onCityChange("");
            }}
          >
            <option value="">Select a state or region</option>
            {states.map((s) => (
              <option key={s.code} value={s.name}>
                {s.name}
              </option>
            ))}
          </Select>
        ) : (
          <Input
            value={state}
            onChange={(e) => onStateChange(e.target.value)}
            placeholder="State, province or region"
          />
        )}
      </Field>

      <Field
        label="City"
        htmlFor="city"
        required
        hint={
          selectedState && cities.length === 0
            ? "No list for this region — type the city in full."
            : undefined
        }
      >
        {cities.length > 0 ? (
          <>
            {/*
              * A combo box, not a closed list.
              *
              * The <input list> pattern offers every known city while still
              * accepting one that is missing — which matters here, because
              * coverage outside the big cities is patchy and a host in a
              * smaller town must not be locked out.
              */}
            <Input
              value={city}
              onChange={(e) => onCityChange(e.target.value)}
              list="city-options"
              placeholder="Start typing, or pick from the list"
            />
            <datalist id="city-options">
              {cities.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </>
        ) : (
          <Input
            value={city}
            onChange={(e) => onCityChange(e.target.value)}
            placeholder="City or town"
          />
        )}
      </Field>
    </>
  );
}

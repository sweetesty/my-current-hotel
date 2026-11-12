"use client";

import * as React from "react";
import { Check, Copy, Navigation } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

/**
 * Getting to the place you have booked.
 *
 * The address was plain text. Somebody standing outside an airport with a
 * driver waiting had to retype "Aminu Kano Crescent, Wuse II, Abuja" into
 * another app, by hand, on a phone — at exactly the moment they are least
 * able to.
 *
 * Two actions, because they fail in different places: directions open the
 * device's map app, which is useless without a signal, and copy works
 * offline and pastes into whatever the driver actually uses.
 */
export function AddressActions({
  address,
  /** Exact coordinates when the host has pinned them. */
  lat,
  lng,
}: {
  address: string;
  lat?: number;
  lng?: number;
}) {
  const [copied, setCopied] = React.useState(false);

  /**
   * Coordinates beat the written address when we have them.
   *
   * Geocoding a Nigerian street address is unreliable — a search for a
   * crescent in Wuse II can land a driver in the wrong district entirely.
   * The host's pin is the point they told us guests should arrive at, so it
   * is what navigation should aim for. `q=lat,lng` is understood by Google
   * Maps, Apple Maps and most ride-hailing apps.
   */
  const hasPin = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);

  const mapsUrl = hasPin
    ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      toast.success("Address copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access is refused in some in-app browsers; saying so beats
      // a button that silently does nothing.
      toast.error("Couldn't copy — select the address and copy it manually.");
    }
  }

  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" asChild leadingIcon={<Navigation aria-hidden />}>
        {/*
          * A new tab, and noreferrer.
          *
          * Opening maps in place would lose the trip page a guest may still
          * need — the door code is on it.
          */}
        <a href={mapsUrl} target="_blank" rel="noopener noreferrer">
          Directions
        </a>
      </Button>

      <Button
        size="sm"
        variant="ghost"
        onClick={copy}
        leadingIcon={copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      >
        {copied ? "Copied" : "Copy address"}
      </Button>
    </div>
  );
}

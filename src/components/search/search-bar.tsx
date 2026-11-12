"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import { CalendarDays, Search, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DateRangeCalendar, DateRangeLabel, type DateRangeValue } from "./date-range-picker";
import { DestinationInput } from "./destination-input";
import { DEFAULT_GUESTS, GuestLabel, GuestSelector, guestSummary, type GuestValue } from "./guest-selector";
import { formatDate, formatDateRange } from "@/lib/format";
import { recordSearch } from "@/lib/recent-searches";
import { cn } from "@/lib/utils";

const popoverClass =
  "z-50 rounded-2xl border border-border bg-surface-overlay p-5 shadow-e4 animate-scale-in";

/**
 * The primary search control.
 *
 * `hero` is the homepage treatment — tall, labelled, generous.
 * `compact` lives inside the 64px header on search and listing pages. It is a
 * genuinely different layout rather than a scaled-down hero: labels are dropped,
 * values become the content, and the whole thing is pinned to a 48px pill so it
 * cannot overflow the header.
 *
 * Both produce the same URL. The search page reads its entire state from the
 * query string, so results stay shareable and the back button behaves.
 */
export function SearchBar({
  size = "hero",
  initial,
  className,
}: {
  size?: "hero" | "compact";
  initial?: Partial<{ place: string; checkIn: string; checkOut: string } & GuestValue>;
  className?: string;
}) {
  const router = useRouter();

  const [place, setPlace] = React.useState(initial?.place ?? "");
  const [dates, setDates] = React.useState<DateRangeValue>({
    checkIn: initial?.checkIn ?? null,
    checkOut: initial?.checkOut ?? null,
  });
  const [guests, setGuests] = React.useState<GuestValue>({
    adults: initial?.adults ?? DEFAULT_GUESTS.adults,
    children: initial?.children ?? DEFAULT_GUESTS.children,
    infants: initial?.infants ?? DEFAULT_GUESTS.infants,
    rooms: initial?.rooms ?? DEFAULT_GUESTS.rooms,
  });

  const [datesOpen, setDatesOpen] = React.useState(false);
  const [guestsOpen, setGuestsOpen] = React.useState(false);

  function submit(e?: React.FormEvent) {
    e?.preventDefault();

    const params = new URLSearchParams();
    if (place.trim()) params.set("place", place.trim().toLowerCase());
    if (dates.checkIn) params.set("from", dates.checkIn);
    if (dates.checkOut) params.set("to", dates.checkOut);
    params.set("adults", String(guests.adults));
    if (guests.children) params.set("children", String(guests.children));
    if (guests.infants) params.set("infants", String(guests.infants));
    params.set("rooms", String(guests.rooms));

    const href = `/search?${params.toString()}`;

    if (place.trim()) {
      recordSearch({
        place: place.trim().toLowerCase(),
        label:
          dates.checkIn && dates.checkOut
            ? `${place.trim()} · ${formatDateRange(dates.checkIn, dates.checkOut, "en-GB")}`
            : place.trim(),
        checkIn: dates.checkIn ?? undefined,
        checkOut: dates.checkOut ?? undefined,
        adults: guests.adults,
        children: guests.children,
        rooms: guests.rooms,
        href,
      });
    }

    router.push(href);
  }

  return size === "compact" ? (
    <CompactBar
      place={place}
      setPlace={setPlace}
      dates={dates}
      setDates={setDates}
      guests={guests}
      setGuests={setGuests}
      datesOpen={datesOpen}
      setDatesOpen={setDatesOpen}
      guestsOpen={guestsOpen}
      setGuestsOpen={setGuestsOpen}
      onSubmit={submit}
      className={className}
    />
  ) : (
    <HeroBar
      place={place}
      setPlace={setPlace}
      dates={dates}
      setDates={setDates}
      guests={guests}
      setGuests={setGuests}
      datesOpen={datesOpen}
      setDatesOpen={setDatesOpen}
      guestsOpen={guestsOpen}
      setGuestsOpen={setGuestsOpen}
      onSubmit={submit}
      className={className}
    />
  );
}

type BarProps = {
  place: string;
  setPlace: (v: string) => void;
  dates: DateRangeValue;
  setDates: (v: DateRangeValue) => void;
  guests: GuestValue;
  setGuests: (v: GuestValue) => void;
  datesOpen: boolean;
  setDatesOpen: (v: boolean) => void;
  guestsOpen: boolean;
  setGuestsOpen: (v: boolean) => void;
  onSubmit: (e?: React.FormEvent) => void;
  className?: string;
};

/* ======================================================================== */
/* Hero                                                                      */
/* ======================================================================== */

function HeroBar({
  place, setPlace, dates, setDates, guests, setGuests,
  datesOpen, setDatesOpen, guestsOpen, setGuestsOpen, onSubmit, className,
}: BarProps) {
  const field = "flex min-w-0 flex-col justify-center px-5 py-3 text-left transition-colors";

  return (
    <form
      onSubmit={onSubmit}
      role="search"
      aria-label="Search for accommodation"
      className={cn(
        "w-full rounded-2xl border border-border bg-surface shadow-e3 lg:rounded-full",
        className,
      )}
    >
      <div className="grid grid-cols-1 divide-y divide-border-subtle lg:grid-cols-[1.4fr_1.2fr_1fr_auto] lg:divide-x lg:divide-y-0">
        <div className={cn(field, "lg:rounded-l-full")}>
          <label htmlFor="search-destination" className="text-overline text-fg-subtle">
            Destination
          </label>
          <DestinationInput
            id="search-destination"
            value={place}
            onChange={setPlace}
            onSelect={() => setDatesOpen(true)}
            showIcon={false}
            className="mt-0.5 h-7"
          />
        </div>

        <Popover.Root open={datesOpen} onOpenChange={setDatesOpen}>
          <Popover.Trigger asChild>
            <button type="button" className={cn(field, "hover:bg-bg-subtle")}>
              <span className="text-overline text-fg-subtle">Check-in — Check-out</span>
              <span className="mt-0.5">
                <DateRangeLabel value={dates} />
              </span>
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content align="center" sideOffset={12} collisionPadding={16} style={{ maxHeight: "min(var(--radix-popover-content-available-height, 80vh), 80vh)" }} className={cn(popoverClass, "w-[min(92vw,680px)]")}>
              <DateRangeCalendar
                value={dates}
                onChange={(next) => {
                  setDates(next);
                  if (next.checkIn && next.checkOut) {
                    setDatesOpen(false);
                    setGuestsOpen(true);
                  }
                }}
              />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        <Popover.Root open={guestsOpen} onOpenChange={setGuestsOpen}>
          <Popover.Trigger asChild>
            <button type="button" className={cn(field, "hover:bg-bg-subtle")}>
              <span className="text-overline text-fg-subtle">Guests &amp; rooms</span>
              <span className="mt-0.5">
                <GuestLabel value={guests} />
              </span>
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content align="end" sideOffset={12} collisionPadding={16} className={popoverClass}>
              <GuestSelector value={guests} onChange={setGuests} />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        <div className="flex items-center p-2">
          <Button type="submit" size="lg" block className="lg:w-auto lg:rounded-full lg:px-7" leadingIcon={<Search aria-hidden />}>
            Search
          </Button>
        </div>
      </div>
    </form>
  );
}

/* ======================================================================== */
/* Compact — fits inside the 64px header                                     */
/* ======================================================================== */

function CompactBar({
  place, setPlace, dates, setDates, guests, setGuests,
  datesOpen, setDatesOpen, guestsOpen, setGuestsOpen, onSubmit, className,
}: BarProps) {
  const [editingPlace, setEditingPlace] = React.useState(false);

  const segment =
    "flex h-full min-w-0 items-center px-4 text-left text-body-sm text-fg transition-colors hover:bg-bg-subtle";

  const dateLabel =
    dates.checkIn && dates.checkOut
      ? `${formatDate(dates.checkIn, "en-GB", "short")} – ${formatDate(dates.checkOut, "en-GB", "short")}`
      : "Any dates";

  return (
    <form
      onSubmit={onSubmit}
      role="search"
      aria-label="Search for accommodation"
      className={cn(
        // Fixed 48px so it can never push the 64px header out of shape.
        "flex h-12 w-full max-w-2xl items-center overflow-hidden rounded-full border border-border bg-surface shadow-e1 transition-shadow hover:shadow-e2",
        className,
      )}
    >
      {/* ------------------------------------------------------ destination */}
      <div className="flex h-full min-w-0 flex-[1.3] items-center">
        {editingPlace ? (
          <div className="flex h-full min-w-0 flex-1 items-center pl-4">
            <DestinationInput
              id="header-destination"
              value={place}
              onChange={setPlace}
              onSelect={() => {
                setEditingPlace(false);
                setDatesOpen(true);
              }}
              placeholder="Where to?"
              showIcon={false}
              autoFocus
              className="h-full min-w-0 flex-1"
              inputClassName="text-body-sm"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setEditingPlace(true)}
            className={cn(segment, "flex-1 font-medium")}
          >
            <span className="truncate">
              {place ? (
                <span className="capitalize">{place}</span>
              ) : (
                <span className="text-fg-subtle">Anywhere</span>
              )}
            </span>
          </button>
        )}
      </div>

      <span className="h-6 w-px shrink-0 bg-border" aria-hidden />

      {/* ------------------------------------------------------------ dates */}
      <Popover.Root open={datesOpen} onOpenChange={setDatesOpen}>
        <Popover.Trigger asChild>
          <button type="button" className={cn(segment, "hidden flex-1 sm:flex")}>
            <CalendarDays className="mr-2 size-3.5 shrink-0 text-fg-subtle" aria-hidden />
            <span className={cn("truncate", !dates.checkIn && "text-fg-subtle")}>{dateLabel}</span>
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="center" sideOffset={14} collisionPadding={16} style={{ maxHeight: "min(var(--radix-popover-content-available-height, 80vh), 80vh)" }} className={cn(popoverClass, "w-[min(92vw,680px)]")}>
            <DateRangeCalendar
              value={dates}
              onChange={(next) => {
                setDates(next);
                if (next.checkIn && next.checkOut) {
                  setDatesOpen(false);
                  setGuestsOpen(true);
                }
              }}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      <span className="hidden h-6 w-px shrink-0 bg-border sm:block" aria-hidden />

      {/* ----------------------------------------------------------- guests */}
      <Popover.Root open={guestsOpen} onOpenChange={setGuestsOpen}>
        <Popover.Trigger asChild>
          <button type="button" className={cn(segment, "hidden flex-1 md:flex")}>
            <Users className="mr-2 size-3.5 shrink-0 text-fg-subtle" aria-hidden />
            <span className="truncate">{guestSummary(guests)}</span>
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="end" sideOffset={14} collisionPadding={16} className={popoverClass}>
            <GuestSelector value={guests} onChange={setGuests} />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {/* ----------------------------------------------------------- submit */}
      <div className="flex h-full shrink-0 items-center pr-1.5">
        <button
          type="submit"
          aria-label="Search"
          className="flex size-9 items-center justify-center rounded-full bg-brand text-brand-fg shadow-e1 transition-colors hover:bg-brand-hover active:translate-y-px"
        >
          <Search className="size-4" aria-hidden />
        </button>
      </div>
    </form>
  );
}

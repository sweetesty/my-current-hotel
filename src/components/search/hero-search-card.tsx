"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import { ArrowRight, CalendarDays, Clock, MapPin, Search, ShieldCheck, Users } from "lucide-react";

import { DateRangeCalendar, type DateRangeValue } from "./date-range-picker";
import { DestinationInput } from "./destination-input";
import { DEFAULT_GUESTS, GuestSelector, guestSummary, type GuestValue } from "./guest-selector";
import { formatDate, formatDateRange } from "@/lib/format";
import { recordSearch, useRecentSearches } from "@/lib/recent-searches";
import { cn } from "@/lib/utils";

const popoverClass =
  "z-50 rounded-2xl border border-border bg-surface-overlay p-5 shadow-e4 animate-scale-in";

/**
 * The floating hero search card.
 *
 * A vertical card rather than the horizontal bar, because it sits *over* the
 * photograph rather than under the headline. The elevation and the hairline
 * highlight at the top edge are what sell it as floating — a flat panel on a
 * photo reads as a hole punched in the image.
 *
 * Fields reveal in sequence via the `.stagger` utility: CSS, not JS, so the
 * animation begins at first paint rather than after hydration.
 */
export function HeroSearchCard({ className }: { className?: string }) {
  const router = useRouter();

  const [place, setPlace] = React.useState("");
  const [dates, setDates] = React.useState<DateRangeValue>({ checkIn: null, checkOut: null });
  const [guests, setGuests] = React.useState<GuestValue>(DEFAULT_GUESTS);
  const [datesOpen, setDatesOpen] = React.useState(false);
  const [guestsOpen, setGuestsOpen] = React.useState(false);
  const recent = useRecentSearches();

  function submit(e: React.FormEvent) {
    e.preventDefault();

    const params = new URLSearchParams();
    if (place.trim()) params.set("place", place.trim().toLowerCase());
    if (dates.checkIn) params.set("from", dates.checkIn);
    if (dates.checkOut) params.set("to", dates.checkOut);
    params.set("adults", String(guests.adults));
    if (guests.children) params.set("children", String(guests.children));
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

  const fieldClass =
    "w-full rounded-lg border border-border bg-surface px-3.5 py-3 text-left transition-[border-color,box-shadow] duration-150 hover:border-border-strong focus-visible:border-brand";

  return (
    <form
      onSubmit={submit}
      role="search"
      aria-label="Search for accommodation"
      className={cn(
        "relative w-full rounded-2xl border border-border/80 bg-surface p-5 shadow-e4",
        // The hairline along the top edge catches the light and is most of what
        // makes the card read as lifted off the photograph behind it.
        "before:pointer-events-none before:absolute before:inset-x-5 before:top-0 before:h-px",
        "before:bg-gradient-to-r before:from-transparent before:via-white/70 before:to-transparent",
        "dark:before:via-white/20",
        "animate-slide-in-right [animation-delay:320ms]",
        className,
      )}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-h3 text-fg">Find your stay</h2>
          <p className="mt-0.5 text-body-sm text-fg-muted">Complete prices. No hidden fees.</p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-success-bg px-2.5 py-1 text-caption font-medium text-success-fg">
          <ShieldCheck className="size-3" aria-hidden />
          Free cancellation
        </span>
      </div>

      {/*
        One tap back into the last search. Travellers compare the same trip
        several times across days, and retyping a destination and a date range
        every visit is the single most tedious thing about booking anything.
      */}
      {recent.length > 0 && (
        <div className="mb-4 animate-fade-in">
          <p className="mb-1.5 text-overline text-fg-subtle">Pick up where you left off</p>
          <button
            type="button"
            onClick={() => router.push(recent[0]!.href)}
            className="group flex w-full items-center gap-2.5 rounded-lg border border-border bg-bg-subtle px-3 py-2.5 text-left transition-colors hover:border-border-strong hover:bg-bg-muted"
          >
            <Clock className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body-sm font-medium text-fg">
                {recent[0]!.label}
              </span>
              <span className="block truncate text-caption text-fg-muted tnum">
                {recent[0]!.adults + recent[0]!.children} guest
                {recent[0]!.adults + recent[0]!.children === 1 ? "" : "s"} · {recent[0]!.rooms} room
                {recent[0]!.rooms === 1 ? "" : "s"}
              </span>
            </span>
            <ArrowRight
              className="size-3.5 shrink-0 text-fg-subtle transition-transform duration-200 group-hover:translate-x-0.5"
              aria-hidden
            />
          </button>
        </div>
      )}

      <div
        className="stagger space-y-3"
        style={
          {
            "--stagger-base": "420ms",
            "--stagger-step": "80ms",
          } as React.CSSProperties
        }
      >
        {/* ------------------------------------------------------ destination */}
        <div style={{ "--i": 0 } as React.CSSProperties}>
          <label htmlFor="hero-destination" className="mb-1.5 block text-overline text-fg-subtle">
            Where
          </label>
          <div className={cn(fieldClass, "flex items-center gap-2.5 py-0 pl-3.5 pr-2")}>
            <MapPin className="size-4 shrink-0 text-fg-subtle" aria-hidden />
            <DestinationInput
              id="hero-destination"
              value={place}
              onChange={setPlace}
              onSelect={() => setDatesOpen(true)}
              placeholder="City, region or property"
              showIcon={false}
              className="h-12 min-w-0 flex-1"
              inputClassName="text-body"
            />
          </div>
        </div>

        {/* ------------------------------------------------------------ dates */}
        <div style={{ "--i": 1 } as React.CSSProperties}>
          <span className="mb-1.5 block text-overline text-fg-subtle">When</span>
          <Popover.Root open={datesOpen} onOpenChange={setDatesOpen}>
            <Popover.Trigger asChild>
              <button type="button" className={cn(fieldClass, "flex items-center gap-2.5")}>
                <CalendarDays className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                <span
                  className={cn(
                    "truncate text-body",
                    dates.checkIn ? "text-fg" : "text-fg-subtle",
                  )}
                >
                  {dates.checkIn && dates.checkOut
                    ? `${formatDate(dates.checkIn, "en-GB", "short")} – ${formatDate(dates.checkOut, "en-GB", "short")}`
                    : "Add your dates"}
                </span>
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="start"
                sideOffset={10}
                collisionPadding={16}
                className={cn(popoverClass, "w-[min(92vw,660px)]")}
              >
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
        </div>

        {/* ----------------------------------------------------------- guests */}
        <div style={{ "--i": 2 } as React.CSSProperties}>
          <span className="mb-1.5 block text-overline text-fg-subtle">Who</span>
          <Popover.Root open={guestsOpen} onOpenChange={setGuestsOpen}>
            <Popover.Trigger asChild>
              <button type="button" className={cn(fieldClass, "flex items-center gap-2.5")}>
                <Users className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                <span className="truncate text-body text-fg">{guestSummary(guests)}</span>
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="start"
                sideOffset={10}
                collisionPadding={16}
                className={popoverClass}
              >
                <GuestSelector value={guests} onChange={setGuests} />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>

        {/* ----------------------------------------------------------- submit */}
        <div style={{ "--i": 3 } as React.CSSProperties} className="pt-1">
          <button
            type="submit"
            className={cn(
              "group flex h-13 w-full items-center justify-center gap-2 rounded-lg bg-brand px-6",
              "text-body-lg font-medium text-brand-fg shadow-e2",
              "transition-[background-color,box-shadow,transform] duration-150",
              "hover:bg-brand-hover hover:shadow-e3 active:translate-y-px",
            )}
          >
            <Search className="size-[18px]" aria-hidden />
            Search stays
            <ArrowRight
              className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
              aria-hidden
            />
          </button>
        </div>
      </div>
    </form>
  );
}

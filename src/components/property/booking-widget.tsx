"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import { AlertTriangle, BedDouble, Check, ChevronDown, ShieldCheck, Users, Zap } from "lucide-react";
import { toast } from "sonner";

import { PriceBreakdown } from "./price-breakdown";
import { DateRangeCalendar, type DateRangeValue } from "@/components/search/date-range-picker";
import { DEFAULT_GUESTS, GuestSelector, guestSummary, type GuestValue } from "@/components/search/guest-selector";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { AVAILABILITY_MESSAGES, checkUnitAvailability } from "@/lib/availability";
import { CANCELLATION_POLICIES } from "@/lib/data/taxonomy";
import type { Property } from "@/lib/data/types";
import { addDays, formatDate, formatMoney, nightsBetween, parseDate, toISODate } from "@/lib/format";
import { freeCancellationUntil, quote } from "@/lib/pricing";
import { cn } from "@/lib/utils";

/**
 * Booking widget.
 *
 * Prices and availability shown here are computed by the same modules the server
 * uses. On submit the server re-quotes and re-checks availability before taking
 * any money — this component is a fast preview, never the source of truth.
 */
export function BookingWidget({
  property,
  initialUnitId,
  className,
  blockedDatesByUnit,
}: {
  property: Property;
  initialUnitId?: string;
  className?: string;
  /**
   * Taken nights per unit id, resolved on the server from
   * public.unit_blocked_dates (0043).
   *
   * Passed down rather than fetched here because this is a client component
   * and availability must not be a round trip per keystroke in the calendar.
   * The server re-checks exactly before any money moves — this is the preview
   * that stops a guest picking a date they cannot have.
   */
  blockedDatesByUnit?: Record<string, string[]>;
}) {
  const router = useRouter();

  const [unitId, setUnitId] = React.useState(initialUnitId ?? property.units[0]!.id);
  const [dates, setDates] = React.useState<DateRangeValue>(() => {
    const start = addDays(new Date(), 21);
    return {
      checkIn: toISODate(start),
      checkOut: toISODate(addDays(start, Math.max(property.minNights, 3))),
    };
  });
  const [guests, setGuests] = React.useState<GuestValue>(DEFAULT_GUESTS);
  const [datesOpen, setDatesOpen] = React.useState(false);
  const [guestsOpen, setGuestsOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const unit = property.units.find((u) => u.id === unitId) ?? property.units[0]!;

  /*
   * There is deliberately no effect syncing `unitId` to `initialUnitId`.
   *
   * Mirroring a prop into state inside useEffect causes a cascading render and
   * fights the user: pick a room, and the next parent re-render snaps it back.
   * The initial value is seeded in useState above; if a caller ever needs to
   * force a different room, it should remount with `key={unitId}` instead.
   */

  const hasDates = !!dates.checkIn && !!dates.checkOut;

  const blockedForUnit = blockedDatesByUnit?.[unit.id];

  const availability = hasDates
    ? checkUnitAvailability(
        property,
        unit,
        { checkIn: dates.checkIn!, checkOut: dates.checkOut! },
        { adults: guests.adults, children: guests.children },
        guests.rooms,
        undefined,
        blockedForUnit,
      )
    : null;

  const breakdown = hasDates
    ? quote({
        property,
        unit,
        checkIn: dates.checkIn!,
        checkOut: dates.checkOut!,
        adults: guests.adults,
        children: guests.children,
        rooms: guests.rooms,
      })
    : null;

  const policy = CANCELLATION_POLICIES[property.cancellationTier];
  const freeCancel = dates.checkIn ? freeCancellationUntil(property.cancellationTier, dates.checkIn) : null;
  const canBook = !!availability?.available;

  function submit() {
    if (!canBook || !breakdown) return;
    setSubmitting(true);

    const params = new URLSearchParams({
      property: property.slug,
      unit: unit.id,
      from: dates.checkIn!,
      to: dates.checkOut!,
      adults: String(guests.adults),
      children: String(guests.children),
      rooms: String(guests.rooms),
    });

    // A hold is created server-side; the quote id in the URL is what checkout prices against.
    toast.success(
      property.bookingMode === "instant" ? "Dates held for 15 minutes" : "Sending your request",
      {
        description:
          property.bookingMode === "instant"
            ? "Complete payment before the hold expires to confirm."
            : `${property.title.split(",")[0]} usually replies within a few hours.`,
      },
    );

    router.push(`/book?${params.toString()}`);
  }

  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-surface p-5 shadow-e3",
        className,
      )}
    >
      {/* ------------------------------------------------------------ price */}
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-fg">
          <span className="text-h2 tnum">{formatMoney(unit.baseNightlyMinor, property.currency)}</span>
          <span className="text-body text-fg-muted"> / night</span>
        </p>
        {property.bookingMode === "instant" ? (
          <Badge tone="brand" size="sm">
            <Zap aria-hidden />
            Instant book
          </Badge>
        ) : (
          <Badge tone="neutral" size="sm">
            Request to book
          </Badge>
        )}
      </div>

      {/* ------------------------------------------------- unit (room type) */}
      {property.units.length > 1 && (
        <label className="mt-4 block">
          <span className="text-overline text-fg-subtle">Room type</span>
          <div className="relative mt-1">
            <select
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="h-11 w-full appearance-none rounded-md border border-border bg-surface px-3 pr-9 text-body text-fg hover:border-border-strong focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
            >
              {property.units.filter((u) => u.isActive).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} — {formatMoney(u.baseNightlyMinor, property.currency)}/night
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
          </div>
        </label>
      )}

      {/* ------------------------------------------------------ date/guests */}
      <div className="mt-4 overflow-hidden rounded-lg border border-border">
        <Popover.Root open={datesOpen} onOpenChange={setDatesOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              className="grid w-full grid-cols-2 divide-x divide-border text-left transition-colors hover:bg-bg-subtle"
            >
              <span className="px-3 py-2.5">
                <span className="block text-overline text-fg-subtle">Check-in</span>
                <span className="block text-body text-fg">
                  {dates.checkIn ? formatDate(dates.checkIn, "en-GB") : "Add date"}
                </span>
              </span>
              <span className="px-3 py-2.5">
                <span className="block text-overline text-fg-subtle">Check-out</span>
                <span className="block text-body text-fg">
                  {dates.checkOut ? formatDate(dates.checkOut, "en-GB") : "Add date"}
                </span>
              </span>
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={10}
              collisionPadding={16}
              // Capped to the space Radix measured — see the note in
              // hero-search-card. Without it a flipped panel runs off-screen.
              style={{ maxHeight: "min(var(--radix-popover-content-available-height, 80vh), 80vh)" }}
              /*
               * Capped to the VIEWPORT, and allowed to scroll.
               *
               * It was `w-[min(92vw,660px)]`, which looks viewport-aware and
               * is not: 92vw is measured against the window, but the panel
               * hangs off a trigger in the right-hand sidebar, so on a
               * narrower window the 660px box ran off the left edge and the
               * first month's dates were cut in half.
               *
               * `max-w-[calc(100vw-2rem)]` is the real bound; the grid below
               * stacks to one month when there is not room for two, so the
               * dates stay reachable rather than merely clipped more neatly.
               */
              className="z-50 w-[min(92vw,660px)] max-w-[calc(100vw-2rem)] max-h-[min(80vh,42rem)] overflow-y-auto overscroll-contain rounded-2xl border border-border bg-surface-overlay p-5 shadow-e4 animate-scale-in"
            >
              <DateRangeCalendar
                value={dates}
                onChange={(next) => {
                  setDates(next);
                  if (next.checkIn && next.checkOut) setDatesOpen(false);
                }}
                minNights={property.minNights}
                blockedDates={blockedForUnit}
              />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        <Popover.Root open={guestsOpen} onOpenChange={setGuestsOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              className="flex w-full items-center justify-between gap-2 border-t border-border px-3 py-2.5 text-left transition-colors hover:bg-bg-subtle"
            >
              <span>
                <span className="block text-overline text-fg-subtle">Guests</span>
                <span className="block text-body text-fg">{guestSummary(guests)}</span>
              </span>
              <ChevronDown className="size-4 shrink-0 text-fg-subtle" aria-hidden />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={10}
              collisionPadding={16}
              // Capped to the space Radix measured — see the note in
              // hero-search-card. Without it a flipped panel runs off-screen.
              style={{ maxHeight: "min(var(--radix-popover-content-available-height, 80vh), 80vh)" }}
              className="z-50 rounded-2xl border border-border bg-surface-overlay p-5 shadow-e4 animate-scale-in"
            >
              <GuestSelector value={guests} onChange={setGuests} />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>

      {/* --------------------------------------------------- availability */}
      {availability && !availability.available && (
        <Alert tone="warning" className="mt-4" icon={AlertTriangle}>
          {AVAILABILITY_MESSAGES[availability.reason]}
          {availability.reason === "min_nights" && ` — minimum ${property.minNights} nights.`}
          {availability.reason === "dates_taken" && " Try shifting your dates by a day or two."}
        </Alert>
      )}

      {availability?.available && availability.instancesLeft <= 2 && availability.totalInstances > 1 && (
        <p className="mt-3 flex items-center gap-1.5 text-body-sm font-medium text-warning-fg">
          <AlertTriangle className="size-3.5" aria-hidden />
          Only {availability.instancesLeft} left for your dates
        </p>
      )}

      {/* ------------------------------------------------------------ CTA */}
      <Button
        block
        size="lg"
        className="mt-4"
        disabled={!canBook}
        loading={submitting}
        loadingText="Holding your dates…"
        onClick={submit}
      >
        {property.bookingMode === "instant" ? "Reserve" : "Request to book"}
      </Button>
      <p className="mt-2 text-center text-body-sm text-fg-muted">
        You won&apos;t be charged yet
      </p>

      {/* ----------------------------------------------------- breakdown */}
      {breakdown && canBook && (
        <>
          <div className="mt-5 border-t border-border-subtle pt-5">
            <PriceBreakdown breakdown={breakdown} />
          </div>

          <ul className="mt-5 space-y-2.5 border-t border-border-subtle pt-5">
            {freeCancel && (
              <li className="flex items-start gap-2.5 text-body-sm text-fg">
                <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                <span>
                  <strong className="font-medium">Free cancellation</strong> until{" "}
                  {formatDate(freeCancel, "en-GB")} — {policy.summary.toLowerCase()}
                </span>
              </li>
            )}
            <li className="flex items-start gap-2.5 text-body-sm text-fg">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              <span>Payment held until 24 hours after check-in</span>
            </li>
            <li className="flex items-start gap-2.5 text-body-sm text-fg">
              <Users className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
              <span>
                Sleeps up to {unit.maxOccupancy} · {unit.bedrooms || "studio"}
                {unit.bedrooms ? ` bedroom${unit.bedrooms === 1 ? "" : "s"}` : ""}
              </span>
            </li>
            <li className="flex items-start gap-2.5 text-body-sm text-fg">
              <BedDouble className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
              <span>
                {unit.bedConfiguration
                  .flatMap((r) => r.beds.map((b) => `${b.count} ${b.type}`))
                  .join(", ")}
              </span>
            </li>
          </ul>
        </>
      )}

      {hasDates && nightsBetween(dates.checkIn!, dates.checkOut!) >= 7 && (
        <p className="mt-4 rounded-lg bg-success-bg px-3 py-2 text-body-sm text-success-fg">
          A weekly discount is already applied to this total.
        </p>
      )}
    </div>
  );
}

/** Mobile sticky footer — price plus a jump to the widget. */
export function MobileBookingBar({ property }: { property: Property }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl lg:hidden">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-body font-semibold text-fg tnum">
            {formatMoney(property.minNightlyMinor, property.currency)}
            <span className="font-normal text-fg-muted"> / night</span>
          </p>
          <p className="text-body-sm text-fg-muted">
            {CANCELLATION_POLICIES[property.cancellationTier].label} cancellation
          </p>
        </div>
        <Button asChild>
          <a href="#booking">Check availability</a>
        </Button>
      </div>
    </div>
  );
}

/** Exposed for the host preview, where dates come from an existing reservation. */
export function nightsLabel(checkIn: string, checkOut: string) {
  const n = nightsBetween(checkIn, checkOut);
  return `${n} night${n === 1 ? "" : "s"} from ${formatDate(toISODate(parseDate(checkIn)), "en-GB")}`;
}

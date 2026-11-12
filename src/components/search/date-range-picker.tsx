"use client";

import * as React from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

import { addDays, formatDate, nightsBetween, parseDate, toISODate } from "@/lib/format";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const MONTH_FMT = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });

type Day = { iso: string; date: Date; inMonth: boolean; isPast: boolean };

function buildMonth(year: number, month: number, todayIso: string): Day[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // Monday-first
  const start = addDays(first, -offset);
  return Array.from({ length: 42 }, (_, i) => {
    const date = addDays(start, i);
    const iso = toISODate(date);
    return { iso, date, inMonth: date.getMonth() === month, isPast: iso < todayIso };
  });
}

export type DateRangeValue = { checkIn: string | null; checkOut: string | null };

/**
 * Two-month range picker.
 *
 * Fully keyboard operable: arrow keys move by day, PageUp/PageDown by month,
 * Enter selects. The grid is a real <table> so screen readers announce the
 * column header (weekday) with each cell.
 */
export function DateRangeCalendar({
  value,
  onChange,
  minNights = 1,
  months = 2,
  className,
  blockedDates,
}: {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  minNights?: number;
  months?: number;
  className?: string;
  /**
   * Nights on which every instance of the unit is taken, as ISO dates.
   *
   * Supplied by the server from public.unit_blocked_dates (0043). Omitted
   * where the calendar is a plain search field with no unit chosen yet — a
   * date cannot be unavailable until you know which room you mean.
   */
  blockedDates?: string[];
}) {
  const blocked = React.useMemo(() => new Set(blockedDates ?? []), [blockedDates]);
  const today = React.useMemo(() => new Date(), []);
  const todayIso = toISODate(today);

  const [cursor, setCursor] = React.useState(() => {
    const base = value.checkIn ? parseDate(value.checkIn) : today;
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });
  const [hovered, setHovered] = React.useState<string | null>(null);
  const [focused, setFocused] = React.useState<string>(value.checkIn ?? todayIso);

  const selecting = value.checkIn && !value.checkOut;
  const provisionalEnd = selecting ? hovered : value.checkOut;

  function inRange(iso: string) {
    if (!value.checkIn || !provisionalEnd) return false;
    const [a, b] = value.checkIn < provisionalEnd ? [value.checkIn, provisionalEnd] : [provisionalEnd, value.checkIn];
    return iso > a && iso < b;
  }

  function select(iso: string) {
    if (!value.checkIn || value.checkOut) {
      onChange({ checkIn: iso, checkOut: null });
      return;
    }
    // Second click earlier than the first restarts the selection rather than erroring.
    if (iso <= value.checkIn) {
      onChange({ checkIn: iso, checkOut: null });
      return;
    }
    if (nightsBetween(value.checkIn, iso) < minNights) {
      onChange({ checkIn: value.checkIn, checkOut: toISODate(addDays(parseDate(value.checkIn), minNights)) });
      return;
    }
    onChange({ checkIn: value.checkIn, checkOut: iso });
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const current = parseDate(focused);
    const move = (days: number) => {
      e.preventDefault();
      const next = toISODate(addDays(current, days));
      setFocused(next);
      const nextDate = parseDate(next);
      if (nextDate < cursor || nextDate >= new Date(cursor.getFullYear(), cursor.getMonth() + months, 1)) {
        setCursor(new Date(nextDate.getFullYear(), nextDate.getMonth(), 1));
      }
    };

    switch (e.key) {
      case "ArrowLeft": return move(-1);
      case "ArrowRight": return move(1);
      case "ArrowUp": return move(-7);
      case "ArrowDown": return move(7);
      case "PageUp": return move(-28);
      case "PageDown": return move(28);
      case "Enter":
      case " ":
        e.preventDefault();
        if (focused >= todayIso) select(focused);
        return;
    }
  }

  return (
    <div className={cn("select-none", className)}>
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
          disabled={cursor <= new Date(today.getFullYear(), today.getMonth(), 1)}
          className="rounded-full p-2 text-fg-muted transition-colors hover:bg-bg-muted hover:text-fg disabled:pointer-events-none disabled:opacity-30"
          aria-label="Previous month"
        >
          <ChevronLeft className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
          className="rounded-full p-2 text-fg-muted transition-colors hover:bg-bg-muted hover:text-fg"
          aria-label="Next month"
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>

      <div
        /*
         * Two months only when there is room for two.
         *
         * The breakpoint is `sm`, which is the WINDOW's width and says
         * nothing about the space this panel actually has — inside a popover
         * anchored to the sidebar, a 640px-wide window happily asks for two
         * months it cannot fit, and the first one gets cut off at the screen
         * edge. `min-w-0` lets each month shrink instead of forcing the grid
         * wider than its container, and the `lg` breakpoint only commits to
         * two columns once the panel can hold them.
         */
        className={cn(
          "grid gap-8 [&>*]:min-w-0",
          months === 2 ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1",
        )}
        onKeyDown={onKeyDown}
        onMouseLeave={() => setHovered(null)}
      >
        {Array.from({ length: months }).map((_, m) => {
          const monthDate = new Date(cursor.getFullYear(), cursor.getMonth() + m, 1);
          const days = buildMonth(monthDate.getFullYear(), monthDate.getMonth(), todayIso);
          return (
            <div key={m} className={cn(m > 0 && "hidden sm:block")}>
              <p className="mb-3 text-center text-body font-semibold text-fg">
                {MONTH_FMT.format(monthDate)}
              </p>
              <table className="w-full border-collapse" role="grid">
                <thead>
                  <tr>
                    {WEEKDAYS.map((d) => (
                      <th
                        key={d}
                        scope="col"
                        className="pb-2 text-center text-caption font-medium text-fg-subtle"
                      >
                        {d}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: 6 }).map((_, w) => (
                    <tr key={w}>
                      {days.slice(w * 7, w * 7 + 7).map((day) => {
                        const isStart = day.iso === value.checkIn;
                        const isEnd = day.iso === value.checkOut;
                        const between = inRange(day.iso);
                        /**
                         * Taken nights are refused here rather than at the
                         * payment step.
                         *
                         * "Dates that are not free should be greyed out" —
                         * they never were, because the old availability engine
                         * invented its blocks from a seeded RNG and knew
                         * nothing about real bookings.
                         */
                        const isBlocked = blocked.has(day.iso);
                        const disabled = day.isPast || isBlocked || !day.inMonth;

                        return (
                          <td key={day.iso} className="p-0">
                            {day.inMonth ? (
                              <button
                                type="button"
                                role="gridcell"
                                tabIndex={day.iso === focused ? 0 : -1}
                                disabled={day.isPast || isBlocked}
                                aria-label={
                                  isBlocked
                                    ? `${formatDate(day.iso, "en-GB", "long")} — not available`
                                    : formatDate(day.iso, "en-GB", "long")
                                }
                                aria-selected={isStart || isEnd}
                                onFocus={() => setFocused(day.iso)}
                                onMouseEnter={() => setHovered(day.iso)}
                                onClick={() => select(day.iso)}
                                className={cn(
                                  "relative flex aspect-square w-full items-center justify-center text-body-sm tnum transition-colors",
                                  "disabled:cursor-not-allowed disabled:text-fg-subtle/40 disabled:line-through",
                                  between && "bg-brand-subtle",
                                  isStart && "rounded-l-full",
                                  isEnd && "rounded-r-full",
                                  (isStart || isEnd) && "bg-brand text-brand-fg font-semibold",
                                  !disabled && !between && !isStart && !isEnd &&
                                    "rounded-full hover:bg-bg-muted",
                                  day.iso === todayIso && !isStart && !isEnd &&
                                    "font-semibold underline underline-offset-4",
                                )}
                              >
                                {day.date.getDate()}
                              </button>
                            ) : (
                              <span className="block aspect-square w-full" />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-border-subtle pt-3">
        <p className="text-body-sm text-fg-muted" aria-live="polite">
          {value.checkIn && value.checkOut
            ? `${nightsBetween(value.checkIn, value.checkOut)} night${nightsBetween(value.checkIn, value.checkOut) === 1 ? "" : "s"} selected`
            : value.checkIn
              ? "Now choose your check-out date"
              : `Choose your check-in date${minNights > 1 ? ` — minimum ${minNights} nights` : ""}`}
        </p>
        {(value.checkIn || value.checkOut) && (
          <button
            type="button"
            onClick={() => onChange({ checkIn: null, checkOut: null })}
            className="text-body-sm font-medium text-brand underline-offset-4 hover:underline"
          >
            Clear dates
          </button>
        )}
      </div>
    </div>
  );
}

/** Read-only trigger label for the search bar. */
export function DateRangeLabel({ value }: { value: DateRangeValue }) {
  if (value.checkIn && value.checkOut) {
    return (
      <span className="truncate text-body text-fg">
        {formatDate(value.checkIn, "en-GB", "short")} – {formatDate(value.checkOut, "en-GB", "short")}
      </span>
    );
  }
  if (value.checkIn) {
    return <span className="truncate text-body text-fg">{formatDate(value.checkIn, "en-GB", "short")} – ?</span>;
  }
  return (
    <span className="inline-flex items-center gap-2 truncate text-body text-fg-subtle">
      <CalendarDays className="size-4 shrink-0" aria-hidden />
      Add dates
    </span>
  );
}

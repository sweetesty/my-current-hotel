"use client";

import * as React from "react";
import {
  Ban, CalendarDays, ChevronLeft, ChevronRight, CircleDollarSign, Lock, X,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { monthGrid, type CalendarDay } from "@/lib/availability";
import type { Property, Unit } from "@/lib/data/types";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_FMT = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });

/**
 * Host availability calendar.
 *
 * Booked nights are rendered but NOT selectable — overlapping a confirmed stay
 * is prevented here in the UI and, authoritatively, by the exclusion constraint
 * on `bookings`. Multi-select drag applies a single bulk update rather than one
 * request per night.
 */
export function AvailabilityCalendar({
  property,
  units,
}: {
  property: Property;
  units: Unit[];
}) {
  const [unitId, setUnitId] = React.useState(units[0]!.id);
  const [cursor, setCursor] = React.useState(() => new Date(2026, 10, 1));
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [dragging, setDragging] = React.useState(false);

  const unit = units.find((u) => u.id === unitId) ?? units[0]!;

  const months = [0, 1].map((offset) => {
    const d = new Date(cursor.getFullYear(), cursor.getMonth() + offset, 1);
    return {
      date: d,
      days: monthGrid(property, unit, d.getFullYear(), d.getMonth(), new Date(2026, 10, 2)),
    };
  });

  const selectable = (day: CalendarDay) =>
    day.inMonth && !day.isPast && !day.blocks.some((b) => b.reason === "booking" && day.instancesLeft === 0);

  function toggle(day: CalendarDay) {
    if (!selectable(day)) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(day.date)) next.delete(day.date);
      else next.add(day.date);
      return next;
    });
  }

  function apply(action: string, detail?: string) {
    const count = selected.size;
    setSelected(new Set());
    toast.success(`${action} applied to ${count} night${count === 1 ? "" : "s"}`, {
      description: detail ?? "Changes sync to every channel within a few minutes.",
    });
  }

  const [bulkPrice, setBulkPrice] = React.useState("");
  const [bulkMinNights, setBulkMinNights] = React.useState("");

  return (
    <div className="space-y-5">
      {/* ----------------------------------------------------------- toolbar */}
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-4 p-4">
          <div className="flex flex-wrap items-end gap-3">
            {units.length > 1 && (
              <label className="block">
                <span className="mb-1 block text-overline text-fg-subtle">Room type</span>
                <Select
                  value={unitId}
                  onChange={(e) => {
                    setUnitId(e.target.value);
                    setSelected(new Set());
                  }}
                  className="w-56"
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.instanceCount} room{u.instanceCount === 1 ? "" : "s"})
                    </option>
                  ))}
                </Select>
              </label>
            )}

            <div className="flex items-center gap-1">
              <Button
                variant="secondary"
                size="icon"
                aria-label="Previous month"
                onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
              >
                <ChevronLeft aria-hidden />
              </Button>
              <Button
                variant="secondary"
                size="icon"
                aria-label="Next month"
                onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
              >
                <ChevronRight aria-hidden />
              </Button>
            </div>
          </div>

          <ul className="flex flex-wrap items-center gap-x-4 gap-y-2 text-body-sm">
            {[
              { label: "Available", className: "bg-surface border border-border" },
              { label: "Booked", className: "bg-brand" },
              { label: "Blocked", className: "bg-fg-subtle" },
              { label: "Selected", className: "bg-accent" },
            ].map((l) => (
              <li key={l.label} className="flex items-center gap-1.5 text-fg-muted">
                <span className={cn("size-3 rounded-sm", l.className)} aria-hidden />
                {l.label}
              </li>
            ))}
          </ul>
        </div>
      </Card>

      {/* ------------------------------------------------------ bulk editor */}
      {selected.size > 0 && (
        <Card className="border-accent/40 bg-accent-subtle">
          <div className="p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-body font-semibold text-accent-subtle-fg tnum">
                {selected.size} night{selected.size === 1 ? "" : "s"} selected
              </p>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelected(new Set())}
                leadingIcon={<X aria-hidden />}
              >
                Clear selection
              </Button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Nightly price" htmlFor="bulkPrice" hint={`Currently ${formatMoney(unit.baseNightlyMinor, property.currency)}`}>
                <Input
                  type="number"
                  inputMode="numeric"
                  value={bulkPrice}
                  onChange={(e) => setBulkPrice(e.target.value)}
                  placeholder={String(unit.baseNightlyMinor / 100)}
                />
              </Field>

              <Field label="Minimum stay" htmlFor="bulkMinNights" hint={`Property default is ${property.minNights}`}>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={bulkMinNights}
                  onChange={(e) => setBulkMinNights(e.target.value)}
                  placeholder={String(property.minNights)}
                />
              </Field>

              <div className="flex items-end">
                <Button
                  block
                  onClick={() => {
                    const parts = [];
                    if (bulkPrice) parts.push(`price ${formatMoney(Number(bulkPrice) * 100, property.currency)}`);
                    if (bulkMinNights) parts.push(`min ${bulkMinNights} nights`);
                    apply("Pricing update", parts.join(", ") || undefined);
                    setBulkPrice("");
                    setBulkMinNights("");
                  }}
                  disabled={!bulkPrice && !bulkMinNights}
                  leadingIcon={<CircleDollarSign aria-hidden />}
                >
                  Apply rates
                </Button>
              </div>

              <div className="flex items-end gap-2">
                <Button
                  variant="secondary"
                  block
                  onClick={() => apply("Block", "These nights are now closed to new bookings.")}
                  leadingIcon={<Ban aria-hidden />}
                >
                  Block
                </Button>
                <Button
                  variant="secondary"
                  block
                  onClick={() => apply("Open", "These nights are bookable again.")}
                >
                  Open
                </Button>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* ----------------------------------------------------------- months */}
      <div
        className="grid gap-6 lg:grid-cols-2"
        onPointerUp={() => setDragging(false)}
        onPointerLeave={() => setDragging(false)}
      >
        {months.map(({ date, days }) => (
          <Card key={date.toISOString()}>
            <div className="p-4">
              <h3 className="mb-4 text-h3">{MONTH_FMT.format(date)}</h3>

              <div className="grid grid-cols-7 gap-1" role="grid" aria-label={MONTH_FMT.format(date)}>
                {WEEKDAYS.map((d) => (
                  <div key={d} className="pb-1 text-center text-caption font-medium text-fg-subtle">
                    {d}
                  </div>
                ))}

                {days.map((day) => {
                  const booked = day.blocks.some((b) => b.reason === "booking");
                  const blocked = day.blocks.some((b) => b.reason !== "booking");
                  const full = day.instancesLeft === 0;
                  const isSelected = selected.has(day.date);
                  const canSelect = selectable(day);

                  if (!day.inMonth) {
                    return <div key={day.date} aria-hidden />;
                  }

                  return (
                    <button
                      key={day.date}
                      type="button"
                      role="gridcell"
                      disabled={!canSelect}
                      // gridcell does not support aria-pressed; selected is the
                      // correct state for a cell within a grid.
                      aria-selected={isSelected}
                      aria-label={`${formatDate(day.date, "en-GB", "long")} — ${
                        full ? "fully booked" : `${day.instancesLeft} of ${day.totalInstances} available`
                      }, ${formatMoney(day.priceMinor, property.currency)}`}
                      onPointerDown={() => {
                        setDragging(true);
                        toggle(day);
                      }}
                      onPointerEnter={() => dragging && toggle(day)}
                      className={cn(
                        "relative flex aspect-square flex-col items-center justify-center rounded-md border p-1 text-center transition-colors",
                        day.isPast && "cursor-not-allowed border-transparent text-fg-subtle/40",
                        !day.isPast && isSelected && "border-accent bg-accent text-accent-fg",
                        !day.isPast && !isSelected && full && booked && "border-brand bg-brand text-brand-fg",
                        !day.isPast && !isSelected && blocked && !booked && "border-transparent bg-bg-muted text-fg-subtle",
                        !day.isPast && !isSelected && !full && !blocked && "border-border bg-surface text-fg hover:border-fg-muted",
                        !canSelect && !day.isPast && "cursor-not-allowed",
                      )}
                    >
                      <span className="text-body-sm font-medium tnum">{Number(day.date.slice(-2))}</span>

                      {!day.isPast && (
                        <span className="text-[10px] leading-tight tnum opacity-85">
                          {formatMoney(day.priceMinor, property.currency, { compact: true })}
                        </span>
                      )}

                      {day.totalInstances > 1 && !day.isPast && (
                        <span className="text-[10px] leading-tight tnum opacity-70">
                          {day.instancesLeft}/{day.totalInstances}
                        </span>
                      )}

                      {blocked && !booked && (
                        <Lock className="absolute right-1 top-1 size-2.5 opacity-60" aria-hidden />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* --------------------------------------------------------- upcoming */}
      <Card>
        <div className="p-5">
          <h3 className="mb-1 text-h3">Blocked periods</h3>
          <p className="mb-4 text-body-sm text-fg-muted">
            Owner stays, maintenance and anything imported from a synced calendar.
          </p>
          <ul className="space-y-2">
            {months
              .flatMap((m) => m.days)
              .flatMap((d) => d.blocks.filter((b) => b.reason !== "booking").map((b) => ({ ...b, date: d.date })))
              .filter((b, i, arr) => arr.findIndex((x) => x.checkIn === b.checkIn) === i)
              .map((b) => (
                <li
                  key={`${b.checkIn}-${b.reason}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-bg-subtle px-3 py-2.5"
                >
                  <span className="flex items-center gap-2 text-body-sm text-fg">
                    <CalendarDays className="size-3.5 text-fg-muted" aria-hidden />
                    <span className="tnum">
                      {formatDate(b.checkIn, "en-GB")} – {formatDate(b.checkOut, "en-GB")}
                    </span>
                    <Badge tone="neutral" size="sm">{b.label ?? b.reason}</Badge>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => toast.success("Block removed — those nights are bookable again.")}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            {months.flatMap((m) => m.days).every((d) => d.blocks.every((b) => b.reason === "booking")) && (
              <li className="text-body-sm text-fg-muted">
                No blocks in this period — every unbooked night is available.
              </li>
            )}
          </ul>
        </div>
      </Card>
    </div>
  );
}

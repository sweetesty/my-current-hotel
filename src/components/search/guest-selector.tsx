"use client";

import * as React from "react";
import { Minus, Plus, Users } from "lucide-react";

import { cn } from "@/lib/utils";

export type GuestValue = {
  adults: number;
  children: number;
  infants: number;
  rooms: number;
};

export const DEFAULT_GUESTS: GuestValue = { adults: 2, children: 0, infants: 0, rooms: 1 };

const FIELDS: {
  key: keyof GuestValue;
  label: string;
  hint: string;
  min: number;
  max: number;
}[] = [
  { key: "adults", label: "Adults", hint: "16 or over", min: 1, max: 16 },
  { key: "children", label: "Children", hint: "Ages 2–15", min: 0, max: 10 },
  { key: "infants", label: "Infants", hint: "Under 2 — usually stay free", min: 0, max: 5 },
  { key: "rooms", label: "Rooms", hint: "Separate rooms or units", min: 1, max: 8 },
];

function Stepper({
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const id = React.useId();
  return (
    <div className="flex items-center justify-between gap-6 py-3">
      <div>
        <p className="text-body font-medium text-fg" id={id}>
          {label}
        </p>
        <p className="text-body-sm text-fg-muted">{hint}</p>
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onChange(Math.max(min, value - 1))}
          disabled={value <= min}
          aria-label={`Decrease ${label.toLowerCase()}`}
          className="flex size-9 items-center justify-center rounded-full border border-border-strong text-fg-muted transition-colors hover:border-fg hover:text-fg disabled:pointer-events-none disabled:opacity-30"
        >
          <Minus className="size-4" aria-hidden />
        </button>
        <output
          aria-labelledby={id}
          className="w-8 text-center text-body font-medium text-fg tnum"
        >
          {value}
        </output>
        <button
          type="button"
          onClick={() => onChange(Math.min(max, value + 1))}
          disabled={value >= max}
          aria-label={`Increase ${label.toLowerCase()}`}
          className="flex size-9 items-center justify-center rounded-full border border-border-strong text-fg-muted transition-colors hover:border-fg hover:text-fg disabled:pointer-events-none disabled:opacity-30"
        >
          <Plus className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

export function GuestSelector({
  value,
  onChange,
  className,
}: {
  value: GuestValue;
  onChange: (v: GuestValue) => void;
  className?: string;
}) {
  return (
    <div className={cn("w-[320px] divide-y divide-border-subtle", className)}>
      {FIELDS.map((f) => (
        <Stepper
          key={f.key}
          label={f.label}
          hint={f.hint}
          min={f.min}
          max={f.max}
          value={value[f.key]}
          onChange={(v) => {
            const next = { ...value, [f.key]: v };
            // Rooms can never exceed the number of adults — one adult per room minimum.
            if (f.key === "adults" && next.rooms > v) next.rooms = v;
            if (f.key === "rooms" && v > next.adults) next.adults = v;
            onChange(next);
          }}
        />
      ))}
      <p className="pt-3 text-body-sm text-fg-muted">
        Guest limits vary by property. We only show stays that fit your party.
      </p>
    </div>
  );
}

export function guestSummary(value: GuestValue) {
  const guests = value.adults + value.children;
  const parts = [`${guests} guest${guests === 1 ? "" : "s"}`];
  if (value.infants > 0) parts.push(`${value.infants} infant${value.infants === 1 ? "" : "s"}`);
  parts.push(`${value.rooms} room${value.rooms === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

export function GuestLabel({ value }: { value: GuestValue }) {
  return (
    <span className="inline-flex items-center gap-2 truncate text-body text-fg">
      <Users className="size-4 shrink-0 text-fg-subtle" aria-hidden />
      {guestSummary(value)}
    </span>
  );
}

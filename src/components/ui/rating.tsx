import { Star } from "lucide-react";

import { formatNumber, formatRating, ratingLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Compact inline rating: ★ 4.9 (184)
 * Used on property cards and anywhere space is tight.
 */
export function Rating({
  value,
  count,
  className,
  size = "md",
  showCount = true,
}: {
  value: number;
  count?: number;
  className?: string;
  size?: "sm" | "md";
  showCount?: boolean;
}) {
  if (!value) {
    return <span className={cn("text-body-sm text-fg-subtle", className)}>No reviews yet</span>;
  }

  return (
    <span
      className={cn("inline-flex items-center gap-1 text-fg", size === "sm" ? "text-body-sm" : "text-body", className)}
    >
      <Star
        className={cn("fill-accent text-accent", size === "sm" ? "size-3.5" : "size-4")}
        aria-hidden
      />
      <span className="font-semibold tnum">{formatRating(value)}</span>
      {showCount && count != null && count > 0 && (
        <span className="text-fg-muted tnum">({formatNumber(count)})</span>
      )}
      <span className="sr-only">
        out of 5, from {formatNumber(count ?? 0)} reviews
      </span>
    </span>
  );
}

/**
 * Large score block with a verbal band — the format travellers scan fastest.
 */
export function RatingScore({
  value,
  count,
  className,
}: {
  value: number;
  count: number;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <div
        className="flex size-12 shrink-0 items-center justify-center rounded-lg rounded-bl-sm bg-brand text-brand-fg"
        aria-hidden
      >
        <span className="text-h3 font-semibold tnum">{formatRating(value)}</span>
      </div>
      <div className="min-w-0">
        <p className="text-body font-semibold text-fg">{ratingLabel(value)}</p>
        <p className="text-body-sm text-fg-muted tnum">{formatNumber(count)} reviews</p>
      </div>
      <span className="sr-only">
        Rated {formatRating(value)} out of 5 — {ratingLabel(value)} — from {formatNumber(count)} reviews
      </span>
    </div>
  );
}

/** Per-category bars on the listing page and host review summary. */
export function RatingBars({
  ratings,
  className,
}: {
  ratings: Record<string, number>;
  className?: string;
}) {
  const LABELS: Record<string, string> = {
    cleanliness: "Cleanliness",
    accuracy: "Accuracy",
    checkIn: "Check-in",
    communication: "Communication",
    location: "Location",
    value: "Value",
  };

  const entries = Object.entries(ratings).filter(([, v]) => typeof v === "number" && v > 0);
  if (!entries.length) return null;

  return (
    <dl className={cn("grid gap-x-10 gap-y-3 sm:grid-cols-2", className)}>
      {entries.map(([key, value]) => (
        <div key={key} className="flex items-center gap-3">
          <dt className="w-28 shrink-0 text-body-sm text-fg-muted">{LABELS[key] ?? key}</dt>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-bg-muted">
            <div
              className="h-full rounded-full bg-fg transition-[width] duration-500"
              style={{ width: `${(value / 5) * 100}%` }}
            />
          </div>
          <dd className="w-8 shrink-0 text-right text-body-sm font-medium text-fg tnum">
            {formatRating(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Interactive star input for the review form. */
export function StarInput({
  value,
  onChange,
  label,
  name,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  name: string;
}) {
  return (
    <fieldset className="flex items-center justify-between gap-4">
      <legend className="sr-only">{label}</legend>
      <span className="text-body text-fg">{label}</span>
      <div className="flex gap-1" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} out of 5`}
            name={name}
            onClick={() => onChange(n)}
            className="rounded p-0.5 transition-transform duration-120 hover:scale-110"
          >
            <Star
              className={cn(
                "size-6 transition-colors",
                n <= value ? "fill-accent text-accent" : "fill-transparent text-border-strong",
              )}
              aria-hidden
            />
          </button>
        ))}
      </div>
    </fieldset>
  );
}

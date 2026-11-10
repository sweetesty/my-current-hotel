import type { LucideIcon } from "lucide-react";
import { TrendingDown, TrendingUp } from "lucide-react";

import { Card } from "./card";
import { cn } from "@/lib/utils";

/**
 * Dashboard KPI tile.
 *
 * A delta is only shown when there is a real comparison period — an invented
 * "+12%" on a dashboard is worse than no number at all.
 */
export function StatTile({
  label,
  value,
  sublabel,
  delta,
  icon: Icon,
  tone = "neutral",
  href,
  className,
}: {
  label: string;
  value: React.ReactNode;
  sublabel?: React.ReactNode;
  delta?: { value: number; label: string };
  icon?: LucideIcon;
  tone?: "neutral" | "success" | "warning" | "danger" | "brand";
  href?: string;
  className?: string;
}) {
  const toneClass = {
    neutral: "bg-bg-muted text-fg-muted",
    brand: "bg-brand-subtle text-brand-subtle-fg",
    success: "bg-success-bg text-success-fg",
    warning: "bg-warning-bg text-warning-fg",
    danger: "bg-danger-bg text-danger-fg",
  }[tone];

  const Wrapper = href ? "a" : "div";

  return (
    <Card interactive={!!href} className={cn("relative", className)}>
      <Wrapper {...(href ? { href } : {})} className="block p-5">
        <div className="flex items-start justify-between gap-3">
          <p className="text-body-sm text-fg-muted">{label}</p>
          {Icon && (
            <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", toneClass)}>
              <Icon className="size-4" aria-hidden />
            </span>
          )}
        </div>

        <p className="mt-2 text-h1 leading-none text-fg tnum">{value}</p>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          {delta && (
            <span
              className={cn(
                "inline-flex items-center gap-1 text-body-sm font-medium tnum",
                delta.value >= 0 ? "text-success-fg" : "text-danger-fg",
              )}
            >
              {delta.value >= 0 ? (
                <TrendingUp className="size-3.5" aria-hidden />
              ) : (
                <TrendingDown className="size-3.5" aria-hidden />
              )}
              {delta.value >= 0 ? "+" : ""}
              {delta.value.toFixed(1)}%
              <span className="font-normal text-fg-subtle">{delta.label}</span>
            </span>
          )}
          {sublabel && <span className="text-body-sm text-fg-muted">{sublabel}</span>}
        </div>
      </Wrapper>
    </Card>
  );
}

/** Horizontal progress meter used for occupancy and completeness. */
export function Meter({
  label,
  value,
  max = 100,
  suffix = "%",
  tone = "brand",
  description,
}: {
  label: string;
  value: number;
  max?: number;
  suffix?: string;
  tone?: "brand" | "success" | "warning" | "danger";
  description?: string;
}) {
  const pct = Math.min(100, (value / max) * 100);
  const bar = {
    brand: "bg-brand",
    success: "bg-success",
    warning: "bg-warning",
    danger: "bg-danger",
  }[tone];

  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="text-body-sm text-fg-muted">{label}</span>
        <span className="text-body font-semibold text-fg tnum">
          {value.toFixed(0)}
          {suffix}
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-bg-muted"
        role="meter"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={label}
      >
        <div className={cn("h-full rounded-full transition-[width] duration-500", bar)} style={{ width: `${pct}%` }} />
      </div>
      {description && <p className="mt-1.5 text-body-sm text-fg-subtle">{description}</p>}
    </div>
  );
}

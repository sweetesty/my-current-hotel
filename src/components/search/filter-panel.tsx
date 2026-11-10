"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Star, X, Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox, FilterPill } from "@/components/ui/form";
import { AMENITY_BY_KEY, PROPERTY_CATEGORIES, PROPERTY_TYPE_BY_KEY } from "@/lib/data/taxonomy";
import type { PropertyCategory, PropertyTypeKey } from "@/lib/data/types";
import { formatMoney, formatNumber } from "@/lib/format";
import { buildSearchHref, type SearchParams, type SearchResult } from "@/lib/search";
import { cn } from "@/lib/utils";

function Group({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("border-b border-border-subtle py-5 first:pt-0 last:border-0", className)}>
      <h3 className="mb-3 text-body font-semibold text-fg">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Filters mutate the URL rather than local state. Every filtered view is
 * therefore linkable, back-button-correct and server-rendered.
 */
export function FilterPanel({
  result,
  className,
  onApplied,
}: {
  result: SearchResult;
  className?: string;
  onApplied?: () => void;
}) {
  const router = useRouter();
  const { params, facets, priceRange } = result;

  const [priceMin, setPriceMin] = React.useState(params.priceMin ?? Math.floor(priceRange.minMinor / 100));
  const [priceMax, setPriceMax] = React.useState(params.priceMax ?? Math.ceil(priceRange.maxMinor / 100));

  const go = React.useCallback(
    (patch: Partial<SearchParams>) => {
      router.push(buildSearchHref({ ...patch, page: 1 }, params), { scroll: false });
      onApplied?.();
    },
    [router, params, onApplied],
  );

  const toggle = <T extends string>(list: T[], value: T) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const sliderMin = Math.floor(priceRange.minMinor / 100);
  const sliderMax = Math.ceil(priceRange.maxMinor / 100);

  return (
    <div className={cn("flex flex-col", className)}>
      {result.appliedFilterCount > 0 && (
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <p className="text-body-sm text-fg-muted tnum">
            {result.appliedFilterCount} filter{result.appliedFilterCount === 1 ? "" : "s"} applied
          </p>
          <button
            type="button"
            onClick={() =>
              go({
                type: [], category: [], amenities: [], rating: undefined, bedrooms: undefined,
                priceMin: undefined, priceMax: undefined, instant: undefined,
                superhost: undefined, freeCancel: undefined,
              })
            }
            className="inline-flex items-center gap-1 text-body-sm font-medium text-brand underline-offset-4 hover:underline"
          >
            <X className="size-3.5" aria-hidden />
            Clear all
          </button>
        </div>
      )}

      {/* ----------------------------------------------------- quick toggles */}
      <Group title="Popular filters">
        <div className="flex flex-wrap gap-2">
          <FilterPill
            active={!!params.instant}
            onClick={() => go({ instant: params.instant ? undefined : "1" })}
          >
            <Zap aria-hidden />
            Instant book
            <span className="text-fg-subtle tnum">({facets.instant})</span>
          </FilterPill>
          <FilterPill
            active={!!params.freeCancel}
            onClick={() => go({ freeCancel: params.freeCancel ? undefined : "1" })}
          >
            Free cancellation
            <span className="text-fg-subtle tnum">({facets.freeCancel})</span>
          </FilterPill>
          <FilterPill
            active={!!params.superhost}
            onClick={() => go({ superhost: params.superhost ? undefined : "1" })}
          >
            Superhost
            <span className="text-fg-subtle tnum">({facets.superhost})</span>
          </FilterPill>
        </div>
      </Group>

      {/* -------------------------------------------------------------- price */}
      <Group title="Price per night">
        <p className="mb-3 text-body-sm text-fg-muted tnum">
          {formatMoney(priceMin * 100, "NGN")} – {formatMoney(priceMax * 100, "NGN")}
          <span className="ml-1 text-fg-subtle">(shown in ₦ for comparison)</span>
        </p>
        <div className="space-y-3">
          <label className="block">
            <span className="text-caption text-fg-muted">Minimum</span>
            <input
              type="range"
              min={sliderMin}
              max={sliderMax}
              step={1000}
              value={priceMin}
              onChange={(e) => setPriceMin(Math.min(Number(e.target.value), priceMax - 1000))}
              onPointerUp={() => go({ priceMin })}
              onKeyUp={() => go({ priceMin })}
              className="mt-1 w-full accent-[var(--brand)]"
              aria-label="Minimum price per night"
            />
          </label>
          <label className="block">
            <span className="text-caption text-fg-muted">Maximum</span>
            <input
              type="range"
              min={sliderMin}
              max={sliderMax}
              step={1000}
              value={priceMax}
              onChange={(e) => setPriceMax(Math.max(Number(e.target.value), priceMin + 1000))}
              onPointerUp={() => go({ priceMax })}
              onKeyUp={() => go({ priceMax })}
              className="mt-1 w-full accent-[var(--brand)]"
              aria-label="Maximum price per night"
            />
          </label>
        </div>
      </Group>

      {/* ------------------------------------------------------- place type */}
      <Group title="Type of place">
        <div className="space-y-3">
          {PROPERTY_CATEGORIES.map((c) => {
            const facet = facets.categories.find((f) => f.key === c.key);
            if (!facet) return null;
            return (
              <Checkbox
                key={c.key}
                checked={params.category.includes(c.key)}
                onCheckedChange={() =>
                  go({ category: toggle(params.category, c.key as PropertyCategory) })
                }
                label={
                  <span className="flex items-baseline gap-2">
                    {c.label}
                    <span className="text-body-sm text-fg-subtle tnum">({facet.count})</span>
                  </span>
                }
                description={c.description}
              />
            );
          })}
        </div>
      </Group>

      {/* ---------------------------------------------------- property type */}
      <Group title="Property type">
        <div className="flex flex-wrap gap-2">
          {facets.types.map((f) => {
            const meta = PROPERTY_TYPE_BY_KEY[f.key as PropertyTypeKey];
            return (
              <FilterPill
                key={f.key}
                active={params.type.includes(f.key as PropertyTypeKey)}
                onClick={() => go({ type: toggle(params.type, f.key as PropertyTypeKey) })}
              >
                {meta?.label ?? f.key}
                <span className="text-fg-subtle tnum">({f.count})</span>
              </FilterPill>
            );
          })}
        </div>
      </Group>

      {/* ------------------------------------------------------------ rating */}
      <Group title="Guest rating">
        <div className="flex flex-wrap gap-2">
          {[4.5, 4.0, 3.5].map((r) => (
            <FilterPill
              key={r}
              active={params.rating === r}
              onClick={() => go({ rating: params.rating === r ? undefined : r })}
            >
              <Star className="fill-accent text-accent" aria-hidden />
              {r.toFixed(1)}+
            </FilterPill>
          ))}
        </div>
      </Group>

      {/* ---------------------------------------------------------- bedrooms */}
      <Group title="Bedrooms">
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4].map((n) => (
            <FilterPill
              key={n}
              active={params.bedrooms === n}
              onClick={() => go({ bedrooms: params.bedrooms === n ? undefined : n })}
            >
              {n}+
            </FilterPill>
          ))}
        </div>
      </Group>

      {/* ---------------------------------------------------------- amenities */}
      <Group title="Amenities">
        <div className="space-y-3">
          {facets.amenities.slice(0, 14).map((f) => (
            <Checkbox
              key={f.key}
              checked={params.amenities.includes(f.key)}
              onCheckedChange={() => go({ amenities: toggle(params.amenities, f.key) })}
              label={
                <span className="flex items-baseline gap-2">
                  {AMENITY_BY_KEY[f.key]?.label ?? f.key}
                  <span className="text-body-sm text-fg-subtle tnum">({f.count})</span>
                </span>
              }
            />
          ))}
        </div>
      </Group>

      {onApplied && (
        <div className="sticky bottom-0 -mx-5 mt-auto border-t border-border bg-surface px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4">
          <Button block onClick={onApplied}>
            Show {formatNumber(result.total)} {result.total === 1 ? "stay" : "stays"}
          </Button>
        </div>
      )}
    </div>
  );
}

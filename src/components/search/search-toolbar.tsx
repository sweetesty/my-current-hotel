"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ArrowUpDown, Check, Map, SlidersHorizontal, X } from "lucide-react";

import { FilterPanel } from "./filter-panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatNumber } from "@/lib/format";
import { buildSearchHref, type SearchResult } from "@/lib/search";
import type { SortKey } from "@/lib/data/types";
import { cn } from "@/lib/utils";

const SORT_OPTIONS: { key: SortKey; label: string; hint: string }[] = [
  { key: "recommended", label: "Recommended", hint: "Rating, reviews and popularity combined" },
  { key: "price_asc", label: "Price: low to high", hint: "Cheapest nightly rate first" },
  { key: "price_desc", label: "Price: high to low", hint: "Most expensive first" },
  { key: "rating_desc", label: "Top rated", hint: "Highest guest score first" },
  { key: "distance_asc", label: "Closest to centre", hint: "Shortest distance from the city centre" },
  { key: "newest", label: "Newest listings", hint: "Most recently published" },
];

export function SearchToolbar({
  result,
  showMap,
  onToggleMap,
}: {
  result: SearchResult;
  showMap: boolean;
  onToggleMap: () => void;
}) {
  const router = useRouter();
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const activeSort = SORT_OPTIONS.find((o) => o.key === result.params.sort) ?? SORT_OPTIONS[0]!;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-body text-fg-muted" aria-live="polite">
        <span className="font-semibold text-fg tnum">{formatNumber(result.total)}</span>{" "}
        {result.total === 1 ? "stay" : "stays"}
        {result.place?.destination ? ` in ${result.place.destination.city}` : result.place ? ` matching “${result.place.value}”` : ""}
      </p>

      <div className="flex items-center gap-2">
        {/* ------------------------------------------------- filters (mobile) */}
        <Dialog.Root open={filtersOpen} onOpenChange={setFiltersOpen}>
          <Dialog.Trigger asChild>
            {/*
              Always available, not just on mobile: when the map is shown the
              filter rail is withdrawn, so this button is the only way in.
            */}
            <Button
              variant="secondary"
              size="sm"
              className={cn(!showMap && "lg:hidden")}
              leadingIcon={<SlidersHorizontal aria-hidden />}
            >
              Filters
              {result.appliedFilterCount > 0 && (
                <Badge tone="brand" size="sm" className="ml-1 tnum">
                  {result.appliedFilterCount}
                </Badge>
              )}
            </Button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45 animate-fade-in" />
            <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[88vh] flex-col rounded-t-2xl border-t border-border bg-surface animate-slide-up sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[420px] sm:rounded-none sm:rounded-l-2xl sm:border-l">
              <div className="flex items-center justify-between border-b border-border-subtle px-5 py-4">
                <Dialog.Title className="text-h3">Filters</Dialog.Title>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Close filters">
                    <X aria-hidden />
                  </Button>
                </Dialog.Close>
              </div>
              <div className="flex-1 overflow-y-auto px-5">
                <FilterPanel result={result} onApplied={() => setFiltersOpen(false)} />
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        {/* ------------------------------------------------------------- sort */}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button variant="secondary" size="sm" leadingIcon={<ArrowUpDown aria-hidden />}>
              <span className="hidden sm:inline">Sort: </span>
              {activeSort.label}
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={8}
              className="z-50 w-72 rounded-xl border border-border bg-surface-overlay p-1.5 shadow-e3 animate-scale-in"
            >
              {SORT_OPTIONS.map((o) => (
                <DropdownMenu.Item
                  key={o.key}
                  onSelect={() =>
                    router.push(buildSearchHref({ sort: o.key, page: 1 }, result.params), { scroll: false })
                  }
                  className="flex cursor-pointer items-start gap-3 rounded-md px-3 py-2.5 outline-none transition-colors data-highlighted:bg-bg-muted"
                >
                  <Check
                    className={cn(
                      "mt-0.5 size-4 shrink-0",
                      o.key === activeSort.key ? "text-brand" : "text-transparent",
                    )}
                    aria-hidden
                  />
                  <span className="min-w-0">
                    <span className={cn("block text-body", o.key === activeSort.key ? "font-semibold text-brand" : "text-fg")}>
                      {o.label}
                    </span>
                    <span className="block text-body-sm text-fg-muted">{o.hint}</span>
                  </span>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        {/* -------------------------------------------------------------- map */}
        <Button
          variant="secondary"
          size="sm"
          onClick={onToggleMap}
          aria-pressed={showMap}
          leadingIcon={<Map aria-hidden />}
          className="hidden xl:inline-flex"
        >
          {showMap ? "Hide map" : "Show map"}
        </Button>
      </div>
    </div>
  );
}

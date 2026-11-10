"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, SearchX } from "lucide-react";
import { toast } from "sonner";

import { FilterPanel } from "./filter-panel";
import { Map } from "./map";
import { SearchToolbar } from "./search-toolbar";
import { SearchResultRow } from "@/components/property/search-result-row";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { buildSearchHref, type SearchResult } from "@/lib/search";
import { cn } from "@/lib/utils";

export function SearchResults({
  result,
  relaxation,
}: {
  result: SearchResult;
  relaxation: { key: string; label: string; patch: Record<string, unknown> } | null;
}) {
  const router = useRouter();
  const [showMap, setShowMap] = React.useState(false);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState<Set<string>>(new Set());

  const toggleSave = React.useCallback(
    (id: string) => {
      setSaved((prev) => {
        const next = new Set(prev);
        const isSaving = !next.has(id);
        if (isSaving) next.add(id);
        else next.delete(id);

        toast[isSaving ? "success" : "message"](
          isSaving ? "Saved to your list" : "Removed from saved",
          {
            description: isSaving ? "Find it again under Saved in your account." : undefined,
            action: isSaving
              ? { label: "View saved", onClick: () => router.push("/wishlists") }
              : undefined,
          },
        );
        return next;
      });
    },
    [router],
  );

  const { params } = result;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
      <SearchToolbar
        result={result}
        showMap={showMap}
        onToggleMap={() => setShowMap((v) => !v)}
      />

      {/*
        Two distinct layouts rather than one that squeezes.

        Map off : filter rail + results, results widen into a 2-up grid on very
                  wide screens.
        Map on  : the filter rail is withdrawn (filters move to the toolbar
                  button) and the space is split evenly between list and map.
                  Trying to fit rail + list + map into one row is what starved
                  the result column.
      */}
      <div
        className={cn(
          "mt-6 gap-6",
          showMap
            ? "grid grid-cols-1 xl:grid-cols-[minmax(28rem,1fr)_minmax(24rem,1fr)]"
            : "grid grid-cols-1 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8",
        )}
      >
        {/* ------------------------------------------------ filters (rail) */}
        {!showMap && (
          <aside className="hidden lg:block">
            <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pr-2">
              <FilterPanel result={result} />
            </div>
          </aside>
        )}

        {/* ------------------------------------------------------- results */}
        <div className="min-w-0">
          {result.total === 0 ? (
            <EmptyState
              icon={SearchX}
              title="No stays match all of your filters"
              description={
                relaxation
                  ? "One filter is doing most of the work here. Relaxing it brings results back."
                  : "Try a different destination, or widen your dates by a day or two."
              }
              primaryAction={
                relaxation
                  ? {
                      label: relaxation.label,
                      onClick: () =>
                        router.push(buildSearchHref(relaxation.patch as never, params), {
                          scroll: false,
                        }),
                    }
                  : { label: "Browse all stays", href: "/search" }
              }
              secondaryAction={{ label: "Clear every filter", href: "/search" }}
            />
          ) : (
            <>
              <ul
                className={cn(
                  "grid gap-4",
                  // Only go 2-up when the map is hidden and there is genuinely room.
                  !showMap && "2xl:grid-cols-2",
                )}
              >
                {result.properties.map((property, i) => (
                  <li key={property.id}>
                    <SearchResultRow
                      property={property}
                      checkIn={params.from}
                      checkOut={params.to}
                      adults={params.adults}
                      childrenCount={params.children}
                      rooms={params.rooms}
                      saved={saved.has(property.id)}
                      onToggleSave={toggleSave}
                      onHover={setActiveId}
                      isActive={activeId === property.id}
                      priority={i < 2}
                    />
                  </li>
                ))}
              </ul>

              {result.totalPages > 1 && (
                <nav
                  className="mt-10 flex flex-wrap items-center justify-center gap-2"
                  aria-label="Search result pages"
                >
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={result.page <= 1}
                    asChild={result.page > 1}
                    leadingIcon={<ChevronLeft aria-hidden />}
                  >
                    {result.page > 1 ? (
                      <Link href={buildSearchHref({ page: result.page - 1 }, params)}>Previous</Link>
                    ) : (
                      <span>Previous</span>
                    )}
                  </Button>

                  <ul className="flex items-center gap-1">
                    {Array.from({ length: result.totalPages }, (_, i) => i + 1).map((n) => (
                      <li key={n}>
                        <Link
                          href={buildSearchHref({ page: n }, params)}
                          aria-current={n === result.page ? "page" : undefined}
                          className={cn(
                            "flex size-10 items-center justify-center rounded-md text-body-sm tnum transition-colors",
                            n === result.page
                              ? "bg-brand font-semibold text-brand-fg"
                              : "text-fg hover:bg-bg-muted",
                          )}
                        >
                          {n}
                        </Link>
                      </li>
                    ))}
                  </ul>

                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={result.page >= result.totalPages}
                    asChild={result.page < result.totalPages}
                    trailingIcon={<ChevronRight aria-hidden />}
                  >
                    {result.page < result.totalPages ? (
                      <Link href={buildSearchHref({ page: result.page + 1 }, params)}>Next</Link>
                    ) : (
                      <span>Next</span>
                    )}
                  </Button>
                </nav>
              )}
            </>
          )}
        </div>

        {/* ---------------------------------------------------------- map */}
        {showMap && result.total > 0 && (
          <div className="min-w-0">
            <Map
              properties={result.properties}
              activeId={activeId}
              onActiveChange={setActiveId}
              className="h-[60vh] xl:sticky xl:top-24 xl:h-[calc(100vh-7rem)]"
            />
          </div>
        )}
      </div>
    </div>
  );
}

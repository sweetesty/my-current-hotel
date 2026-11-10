import type { Metadata } from "next";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { SearchResults } from "@/components/search/search-results";
import { parseSearchParams, searchListings, suggestRelaxation } from "@/lib/search";
import { getCatalogue } from "@/server/queries/catalogue";
import { formatDateRange } from "@/lib/format";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const params = parseSearchParams(await searchParams);
  const { properties, superhostIds } = await getCatalogue();
  const result = searchListings(params, properties, superhostIds);

  const place = result.place?.destination
    ? `${result.place.destination.city}, ${result.place.destination.country}`
    : result.place?.value ?? "everywhere";

  const dates =
    params.from && params.to ? ` · ${formatDateRange(params.from, params.to, "en-GB")}` : "";

  return {
    title: `Stays in ${place}${dates}`,
    description: `${result.total} verified places to stay in ${place}. Complete prices including taxes and fees, with cancellation terms shown before you book.`,
    // Search result pages are paginated, filtered and date-dependent — indexing
    // them produces thin duplicate pages. Destination hubs carry the SEO instead.
    robots: { index: false, follow: true },
  };
}

export default async function SearchPage({ searchParams }: Props) {
  const params = parseSearchParams(await searchParams);
  const { properties, superhostIds } = await getCatalogue();
  const result = searchListings(params, properties, superhostIds);
  const relaxation = result.total === 0 ? suggestRelaxation(params) : null;

  return (
    <>
      <SiteHeader variant="search" />
      <main id="main">
        <SearchResults result={result} relaxation={relaxation} />
      </main>
      <SiteFooter />
    </>
  );
}

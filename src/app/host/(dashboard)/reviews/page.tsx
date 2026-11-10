import type { Metadata } from "next";

import { HostReviews } from "@/components/host/host-reviews";
import { getMyProperties, getMyPropertyMap } from "@/server/queries/properties";
import { getReviewsForHost } from "@/server/queries/reviews";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Reviews",
  robots: { index: false, follow: false },
};

/**
 * Host reviews.
 *
 * Fetches here and hands the data to a client component, because replying to
 * a review needs useState and reading the reviews needs a session. The page
 * previously read everything from fixtures, so every host saw the same
 * fictional reviews of the same fictional properties.
 */
export default async function HostReviewsPage() {
  const host = await requireMyProfile();
  const [properties, propertyMap, reviews] = await Promise.all([
    getMyProperties(),
    getMyPropertyMap(),
    getReviewsForHost(host.id),
  ]);

  return <HostReviews host={host} properties={properties} propertyMap={propertyMap} reviews={reviews} />;
}

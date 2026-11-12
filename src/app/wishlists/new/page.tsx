import type { Metadata } from "next";

import { NewWishlistForm } from "@/components/wishlists/new-wishlist-form";
import { getGuestBadges } from "@/server/queries/badges";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "New list",
  robots: { index: false, follow: false },
};

/**
 * Fetches, then hands off to the interactive half.
 *
 * The page was "use client" in its entirety and took its user from
 * `currentGuest` — one hardcoded fixture person — so the sidebar and avatar
 * belonged to somebody else on every real account. Its submit handler also
 * waited 400ms and announced "List created" without writing anything; see
 * createWishlistAction.
 */
export default async function Page() {
  const user = await requireMyProfile();
  const badges = await getGuestBadges(user.id);

  return <NewWishlistForm user={user} badges={badges} />;
}

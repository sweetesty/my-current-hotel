import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { publicStorageUrl } from "@/lib/storage";
import type { CurrencyCode } from "@/lib/format";

/**
 * Saved places.
 *
 * /wishlists and its two sibling routes read `wishlistsFor(currentGuest.id)`
 * from the fixture layer, so a brand-new account opened Saved and found three
 * lists and eight properties belonging to somebody who does not exist —
 * "Somewhere warm in January", "Work trips — Lagos & Abuja", "One day".
 *
 * RLS on `wishlists` scopes rows to their owner, so the scoping here is the
 * database's rather than a filter this module has to remember.
 */

export type WishlistCardProperty = {
  id: string;
  slug: string;
  title: string;
  city: string;
  photoUrl: string | null;
  minNightlyMinor: number;
  currency: CurrencyCode;
};

export type WishlistSummary = {
  id: string;
  name: string;
  isPublic: boolean;
  createdAt: string;
  properties: WishlistCardProperty[];
};

/** Title lives in property_translations; English preferred, first as fallback. */
function titleOf(rows: { locale: string; title: string }[] | null | undefined): string {
  if (!rows?.length) return "This listing";
  return (rows.find((t) => t.locale === "en") ?? rows[0]!).title ?? "This listing";
}

/**
 * Cover photo first, then the host's ordering.
 *
 * The same rule the listing page uses, so a saved card leads with the image
 * the host chose rather than whichever row the database returned first.
 */
function coverOf(
  photos: { storage_path: string; is_cover: boolean; sort_order: number }[] | null | undefined,
): string | null {
  if (!photos?.length) return null;
  return [...photos].sort(
    (a, b) => Number(b.is_cover) - Number(a.is_cover) || a.sort_order - b.sort_order,
  )[0]!.storage_path;
}

const LIST_SELECT = `
  id, name, is_public, created_at,
  wishlist_items (
    added_at,
    properties (
      id, slug, city, currency,
      property_translations ( locale, title ),
      property_photos ( storage_path, is_cover, sort_order ),
      units ( base_nightly_minor, is_active )
    )
  )
`;

type RawList = {
  id: string;
  name: string;
  is_public: boolean;
  created_at: string;
  wishlist_items:
    | {
        added_at: string;
        properties: {
          id: string;
          slug: string;
          city: string | null;
          currency: string | null;
          property_translations: { locale: string; title: string }[] | null;
          property_photos: { storage_path: string; is_cover: boolean; sort_order: number }[] | null;
          units: { base_nightly_minor: number; is_active: boolean }[] | null;
        } | null;
      }[]
    | null;
};

function toSummary(row: RawList): WishlistSummary {
  const properties = (row.wishlist_items ?? [])
    .map((item) => item.properties)
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => {
      /**
       * "From" price comes from the cheapest ACTIVE room.
       *
       * Including a deactivated room would advertise a nightly rate that
       * cannot actually be booked — the listing page would then show a higher
       * number than the card that brought them there.
       */
      const active = (p.units ?? []).filter((u) => u.is_active);
      const minNightlyMinor = active.length
        ? Math.min(...active.map((u) => Number(u.base_nightly_minor)))
        : 0;

      return {
        id: p.id,
        slug: p.slug,
        title: titleOf(p.property_translations),
        city: p.city ?? "",
        photoUrl: publicStorageUrl("property-photos", coverOf(p.property_photos)) || null,
        minNightlyMinor,
        currency: (p.currency ?? "NGN") as CurrencyCode,
      };
    });

  return {
    id: row.id,
    name: row.name,
    isPublic: row.is_public,
    createdAt: row.created_at,
    properties,
  };
}

export const getMyWishlists = cache(async (): Promise<WishlistSummary[]> => {
  const supabase = await createClient();

  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub as string | undefined;
  if (!userId) return [];

  const { data, error } = await supabase
    .from("wishlists")
    .select(LIST_SELECT)
    // Scoped to the caller. The policy on wishlists is permissive —
    // it also allows reading rows that are public — so RLS alone answers
    // "may I see this", never "is this mine". getMyProperties had the same
    // gap and returned every published listing on the platform.
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("getMyWishlists:", error.message);
    return [];
  }

  return (data as unknown as RawList[]).map(toSummary);
});

/** One list, or null when it is not the caller's. */
export const getMyWishlist = cache(async (listId: string): Promise<WishlistSummary | null> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("wishlists")
    .select(LIST_SELECT)
    .eq("id", listId)
    .maybeSingle();

  if (error && error.code !== "PGRST116") {
    console.error("getMyWishlist:", error.message);
    return null;
  }

  return data ? toSummary(data as unknown as RawList) : null;
});

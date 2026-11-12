import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { publicStorageUrl } from "@/lib/storage";

/**
 * The guest's own review obligations and history.
 *
 * /reviews read `reviewableBookings(currentGuest.id)` and
 * `reviewsByAuthor(currentGuest.id)` from the fixture layer — one hardcoded
 * person — and it also handed that fixture user to the dashboard shell, which
 * is why the avatar in the corner was a stock photograph of somebody else on
 * a real account.
 *
 * Both reads are scoped by RLS to the caller, so what comes back is theirs by
 * construction rather than by a filter this file remembers to apply.
 */

/**
 * A listing's title, which lives in property_translations rather than on the
 * property itself.
 *
 * English is preferred and the first available row is the fallback, so a
 * listing written only in French still shows its own name rather than a gap.
 */
function titleOf(rows: { locale: string; title: string }[] | null | undefined): string {
  if (!rows?.length) return "This listing";
  return (rows.find((t) => t.locale === "en") ?? rows[0]!).title ?? "This listing";
}

export type ReviewableStay = {
  bookingId: string;
  ref: string;
  checkIn: string;
  checkOut: string;
  propertySlug: string;
  propertyTitle: string;
  propertyPhotoUrl: string | null;
  hostGivenName: string;
};

export type WrittenReview = {
  id: string;
  rating: number;
  body: string;
  stayedOn: string;
  publishedAt: string | null;
  propertySlug: string;
  propertyTitle: string;
};

/**
 * Stays that finished, were not cancelled, and have no review from this guest.
 *
 * `completed` only. A stay still running is not over, and a cancelled booking
 * is not something to write about — offering either would send somebody to a
 * review form the server would then refuse (0027 enforces eligibility in the
 * database, which is where it has to be).
 */
export const getMyReviewableStays = cache(async (): Promise<ReviewableStay[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("bookings")
    .select(
      `id, booking_ref, check_in, check_out,
       properties!inner(slug, property_translations(locale, title), property_photos(storage_path, is_cover, sort_order)),
       host:profiles!bookings_host_id_fkey(given_name, display_name),
       reviews(id)`,
    )
    .eq("status", "completed")
    .order("check_out", { ascending: false });

  if (error) {
    console.error("getMyReviewableStays:", error.message);
    return [];
  }

  return (data ?? [])
    .filter((row) => ((row.reviews as unknown[] | null) ?? []).length === 0)
    .map((row) => {
      const property = row.properties as unknown as {
        slug: string;
        property_translations: { locale: string; title: string }[] | null;
        property_photos: { storage_path: string; is_cover: boolean; sort_order: number }[] | null;
      };
      const host = row.host as { given_name: string | null; display_name: string | null } | null;

      // Cover first, then the host's own ordering — the same rule the listing
      // page uses, so the photo here is the one they chose to lead with.
      const photos = [...(property.property_photos ?? [])].sort(
        (a, b) => Number(b.is_cover) - Number(a.is_cover) || a.sort_order - b.sort_order,
      );

      return {
        bookingId: row.id as string,
        ref: row.booking_ref as string,
        checkIn: row.check_in as string,
        checkOut: row.check_out as string,
        propertySlug: property.slug,
        propertyTitle: titleOf(property.property_translations),
        propertyPhotoUrl: publicStorageUrl("property-photos", photos[0]?.storage_path) || null,
        hostGivenName:
          host?.given_name ||
          (host?.display_name ?? "").trim().split(/\s+/)[0] ||
          "your host",
      };
    });
});

/** Reviews this guest has already written. */
export const getMyWrittenReviews = cache(async (): Promise<WrittenReview[]> => {
  const supabase = await createClient();

  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub as string | undefined;
  if (!userId) return [];

  const { data, error } = await supabase
    .from("reviews")
    .select("id, rating_overall, body, published_at, bookings!inner(check_out), properties!inner(slug, property_translations(locale, title))")
    // Scoped to the caller. The policy on reviews is permissive —
    // it also allows reading rows that are public — so RLS alone answers
    // "may I see this", never "is this mine". getMyProperties had the same
    // gap and returned every published listing on the platform.
    .eq("author_id", userId)
    .order("published_at", { ascending: false, nullsFirst: false });

  if (error) {
    console.error("getMyWrittenReviews:", error.message);
    return [];
  }

  return (data ?? []).map((row) => {
    const property = row.properties as unknown as {
      slug: string;
      property_translations: { locale: string; title: string }[] | null;
    };
    return {
      id: row.id as string,
      rating: Number(row.rating_overall ?? 0),
      body: (row.body as string) ?? "",
      stayedOn: (row.bookings as { check_out: string }).check_out,
      publishedAt: (row.published_at as string | null) ?? null,
      propertySlug: property.slug,
      propertyTitle: titleOf(property.property_translations),
    };
  });
});

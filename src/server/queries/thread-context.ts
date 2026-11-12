import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { avatarUrl, publicStorageUrl } from "@/lib/storage";
import type { BookingStatus, Thread } from "@/lib/data/types";

/**
 * The people, listings and bookings a set of threads refers to.
 *
 * The inbox and the thread view resolved all three through the FIXTURE maps —
 * `usersById`, `propertiesById`, `bookingsById` — which return undefined for a
 * real uuid. A conversation with a real host therefore rendered as "?" with no
 * name, no listing title and no booking context: the thread existed, the
 * messages were there, and the screen could not say who it was with.
 *
 * Assembled once on the server and passed down, rather than fetched per row:
 * an inbox of twenty threads would otherwise be sixty queries.
 */

export type ThreadPerson = {
  id: string;
  displayName: string;
  givenName: string;
  avatarUrl: string;
  responseTimeMins?: number;
};

export type ThreadProperty = { id: string; slug: string; title: string; photoUrl: string | null };

export type ThreadBooking = {
  id: string;
  ref: string;
  status: BookingStatus;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  nights: number;
};

export type ThreadContext = {
  people: Record<string, ThreadPerson>;
  properties: Record<string, ThreadProperty>;
  bookings: Record<string, ThreadBooking>;
};

/** English title, first translation as fallback. */
function titleOf(rows: { locale: string; title: string }[] | null | undefined): string {
  if (!rows?.length) return "This listing";
  return (rows.find((t) => t.locale === "en") ?? rows[0]!).title ?? "This listing";
}

export const getThreadContext = cache(async (threads: Thread[]): Promise<ThreadContext> => {
  const personIds = [...new Set(threads.flatMap((t) => t.participantIds))];
  const propertyIds = [...new Set(threads.map((t) => t.propertyId).filter(Boolean))] as string[];
  const bookingIds = [...new Set(threads.map((t) => t.bookingId).filter(Boolean))] as string[];

  const supabase = await createClient();

  /**
   * Three independent reads, issued together.
   *
   * People come from `public_profiles`, never `profiles`: the latter is
   * self-only under RLS, so embedding it returns nothing for the person you
   * are talking to — the same trap that printed "Hosted by —" on the receipt.
   */
  const [peopleRes, propertiesRes, bookingsRes] = await Promise.all([
    personIds.length
      ? supabase
          .from("public_profiles")
          .select("id, display_name, avatar_path, response_time_mins")
          .in("id", personIds)
      : Promise.resolve({ data: [], error: null }),

    propertyIds.length
      ? supabase
          .from("properties")
          .select(
            "id, slug, property_translations(locale, title), property_photos(storage_path, is_cover, sort_order)",
          )
          .in("id", propertyIds)
      : Promise.resolve({ data: [], error: null }),

    bookingIds.length
      ? supabase
          .from("bookings")
          .select("id, booking_ref, status, check_in, check_out, adults, children, nights")
          .in("id", bookingIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  /**
   * A failure in any one of these degrades that part only.
   *
   * A missing listing title should not cost somebody their messages.
   */
  if (peopleRes.error) console.error("getThreadContext people:", peopleRes.error.message);
  if (propertiesRes.error) console.error("getThreadContext properties:", propertiesRes.error.message);
  if (bookingsRes.error) console.error("getThreadContext bookings:", bookingsRes.error.message);

  const people: Record<string, ThreadPerson> = {};
  for (const row of (peopleRes.data ?? []) as Record<string, unknown>[]) {
    const displayName = (row.display_name as string) ?? "";
    people[row.id as string] = {
      id: row.id as string,
      displayName: displayName || "Member",
      // public_profiles exposes no given_name; the first word of a public
      // display name discloses nothing new.
      givenName: displayName.trim().split(/\s+/)[0] || "Member",
      avatarUrl: avatarUrl(row.avatar_path as string | null),
      responseTimeMins: (row.response_time_mins as number | null) ?? undefined,
    };
  }

  const properties: Record<string, ThreadProperty> = {};
  for (const row of (propertiesRes.data ?? []) as Record<string, unknown>[]) {
    const photos = [
      ...((row.property_photos as { storage_path: string; is_cover: boolean; sort_order: number }[]) ??
        []),
    ].sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || a.sort_order - b.sort_order);

    properties[row.id as string] = {
      id: row.id as string,
      slug: row.slug as string,
      title: titleOf(row.property_translations as { locale: string; title: string }[] | null),
      photoUrl: publicStorageUrl("property-photos", photos[0]?.storage_path) || null,
    };
  }

  const bookings: Record<string, ThreadBooking> = {};
  for (const row of (bookingsRes.data ?? []) as Record<string, unknown>[]) {
    bookings[row.id as string] = {
      id: row.id as string,
      ref: row.booking_ref as string,
      status: row.status as BookingStatus,
      checkIn: row.check_in as string,
      checkOut: row.check_out as string,
      adults: (row.adults as number) ?? 0,
      children: (row.children as number) ?? 0,
      nights: (row.nights as number) ?? 0,
    };
  }

  return { people, properties, bookings };
});

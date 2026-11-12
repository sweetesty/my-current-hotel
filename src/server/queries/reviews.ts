import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import type { RatingBreakdown, Review } from "@/lib/data/types";

/**
 * Review reads, from Supabase.
 *
 * Reviews are DOUBLE-BLIND: neither party sees the other's until both have
 * submitted or the 14-day window closes. That rule lives in a trigger and in
 * the RLS policy, not here — so an unpublished review is simply absent from
 * these results rather than being filtered out in TypeScript.
 *
 * The distinction matters. A filter in this file could be forgotten in the
 * next query someone writes; the policy cannot be.
 */

const SELECT = `
  id, booking_id, property_id, author_id, subject_id, review_type, status,
  rating_overall, rating_cleanliness, rating_accuracy, rating_checkin,
  rating_communication, rating_location, rating_value,
  body, private_note, trip_type, submitted_at, published_at, helpful_count
`;

/* eslint-disable @typescript-eslint/no-explicit-any */

function toReview(row: any): Review {
  const ratings: Partial<RatingBreakdown> = {};
  if (row.rating_cleanliness != null) ratings.cleanliness = Number(row.rating_cleanliness);
  if (row.rating_accuracy != null) ratings.accuracy = Number(row.rating_accuracy);
  if (row.rating_checkin != null) ratings.checkIn = Number(row.rating_checkin);
  if (row.rating_communication != null) ratings.communication = Number(row.rating_communication);
  if (row.rating_location != null) ratings.location = Number(row.rating_location);
  if (row.rating_value != null) ratings.value = Number(row.rating_value);

  return {
    id: row.id,
    bookingId: row.booking_id,
    propertyId: row.property_id,
    authorId: row.author_id,
    subjectId: row.subject_id,
    type: row.review_type as Review["type"],
    status: row.status as Review["status"],
    ratingOverall: Number(row.rating_overall),
    ratings,
    body: row.body,
    // The date the stay ENDED, which is what reviews are dated by publicly —
    // not when the review happened to be written.
    stayedOn: row.submitted_at?.slice(0, 10) ?? "",
    tripType: row.trip_type ?? undefined,
    submittedAt: row.submitted_at,
    publishedAt: row.published_at ?? undefined,
    helpfulCount: row.helpful_count ?? 0,
  };
}

/* -------------------------------------------------------------- queries --- */

/** Published reviews for one listing, newest first. */
export const getReviewsForProperty = cache(async (propertyId: string): Promise<Review[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("reviews")
    .select(SELECT)
    .eq("property_id", propertyId)
    .eq("status", "published")
    .eq("review_type", "guest_to_host")
    .order("published_at", { ascending: false });

  if (error) throw new Error(`getReviewsForProperty: ${error.message}`);
  return (data ?? []).map(toReview);
});

/** Published reviews about one host, across all of their listings. */
export const getReviewsForHost = cache(async (hostId: string): Promise<Review[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("reviews")
    .select(SELECT)
    .eq("subject_id", hostId)
    .eq("status", "published")
    .eq("review_type", "guest_to_host")
    .order("published_at", { ascending: false });

  if (error) throw new Error(`getReviewsForHost: ${error.message}`);
  return (data ?? []).map(toReview);
});

/** Reviews the caller wrote. Includes their own unpublished ones. */
export const getMyReviews = cache(async (): Promise<Review[]> => {
  const supabase = await createClient();

  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub as string | undefined;
  if (!userId) return [];

  const { data, error } = await supabase
    .from("reviews")
    .select(SELECT)
    .eq("author_id", userId)
    .order("submitted_at", { ascending: false });

  if (error) throw new Error(`getMyReviews: ${error.message}`);
  return (data ?? []).map(toReview);
});

/**
 * Average and per-category breakdown for a listing.
 *
 * Computed from the published reviews rather than read from
 * properties.rating_avg, so the number next to the reviews always equals the
 * reviews shown. The denormalised column is maintained by a trigger for
 * sorting and search; if the two ever disagree, this is the honest one.
 */
export const getRatingBreakdown = cache(
  async (propertyId: string): Promise<{ average: number; count: number; breakdown: Partial<RatingBreakdown> }> => {
    const reviews = await getReviewsForProperty(propertyId);
    if (reviews.length === 0) return { average: 0, count: 0, breakdown: {} };

    const mean = (pick: (r: Review) => number | undefined) => {
      const values = reviews.map(pick).filter((v): v is number => typeof v === "number");
      if (!values.length) return undefined;
      return values.reduce((a, b) => a + b, 0) / values.length;
    };

    const breakdown: Partial<RatingBreakdown> = {};
    const cleanliness = mean((r) => r.ratings.cleanliness);
    const accuracy = mean((r) => r.ratings.accuracy);
    const checkIn = mean((r) => r.ratings.checkIn);
    const communication = mean((r) => r.ratings.communication);
    const location = mean((r) => r.ratings.location);
    const value = mean((r) => r.ratings.value);

    if (cleanliness != null) breakdown.cleanliness = cleanliness;
    if (accuracy != null) breakdown.accuracy = accuracy;
    if (checkIn != null) breakdown.checkIn = checkIn;
    if (communication != null) breakdown.communication = communication;
    if (location != null) breakdown.location = location;
    if (value != null) breakdown.value = value;

    return {
      average: reviews.reduce((a, r) => a + r.ratingOverall, 0) / reviews.length,
      count: reviews.length,
      breakdown,
    };
  },
);

/**
 * Both sides of one booking's review exchange.
 *
 * The review page searched the review FIXTURES for a matching booking id, so
 * it never found an existing review of a real stay — a guest who had already
 * written one was offered a blank form, and the "has your host reviewed you"
 * half could never be true.
 *
 * RLS decides visibility: a review that has not published yet is readable by
 * its author, which is exactly what this page needs to show somebody their
 * own pending review without leaking the other side's.
 */
export const getReviewsForBooking = cache(async (bookingId: string): Promise<Review[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("reviews")
    .select(SELECT)
    .eq("booking_id", bookingId);

  if (error) {
    console.error("getReviewsForBooking:", error.message);
    return [];
  }

  return (data ?? []).map(toReview);
});

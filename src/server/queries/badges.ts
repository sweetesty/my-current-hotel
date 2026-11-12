import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { getMyUnreadThreadCount } from "@/server/queries/messaging";
import { getMyUnreadNotificationCount } from "@/server/queries/notifications";

/**
 * The counts beside Messages, Notifications and Reviews in the guest sidebar.
 *
 * One place, because the sidebar renders on every signed-in page and three
 * different pages computing it three different ways is how they drift. Wrapped
 * in `cache` so a page that renders the shell twice still makes one round
 * trip per count.
 *
 * Every one of these was previously a fixture call inside guest-nav.ts, so a
 * brand-new account carried "Messages 1 · Notifications 2" — one hardcoded
 * person's figures — across the whole app.
 */
export type GuestBadgeCounts = {
  messages: number;
  notifications: number;
  reviews: number;
};

export const getGuestBadges = cache(async (userId: string): Promise<GuestBadgeCounts> => {
  const supabase = await createClient();

  /**
   * Independent of one another, so they issue concurrently.
   *
   * These sit on the critical path of every signed-in page render; three
   * sequential round trips would be three times the latency for three
   * numbers.
   */
  const [unreadThreads, notifications, reviews] = await Promise.all([
    /**
     * Unread THREADS, not unread messages — the badge sits beside
     * "Messages" meaning conversations needing attention, and counting
     * individual messages makes one chatty host look like twelve separate
     * things to deal with.
     *
     * Reused rather than reimplemented here. The unread rule (never opened
     * counts as unread; otherwise last_read_at vs last_message_at) belongs in
     * one place, and the inbox and this badge disagreeing would be worse than
     * either being wrong.
     */
    getMyUnreadThreadCount(userId),

    getMyUnreadNotificationCount(),

    /**
     * Stays that finished and have no review yet.
     *
     * `completed` only — a cancelled booking is not something to review, and
     * a stay still running is not over.
     */
    supabase
      .from("bookings")
      .select("id, reviews(id)")
      .eq("guest_id", userId)
      .eq("status", "completed"),
  ]);

  if (reviews.error) console.error("getGuestBadges reviews:", reviews.error.message);

  const awaitingReview = (reviews.data ?? []).filter(
    (b) => ((b.reviews as unknown[] | null) ?? []).length === 0,
  ).length;

  return {
    messages: unreadThreads,
    notifications,
    reviews: awaitingReview,
  };
});

import "server-only";

import { cache } from "react";

import { describeDbError } from "@/lib/db-error";
import { createClient } from "@/lib/supabase/server";
import type { Notification } from "@/lib/data/types";

/**
 * The notification feed, for whoever is actually signed in.
 *
 * /notifications called notificationsFor(currentGuest.id) — a hardcoded
 * fixture person — so a brand-new account opened the page and found Adaeze
 * Okonkwo's check-in reminder, her message from Fatima, and her unread count
 * of 2. See 0045.
 *
 * Rows come from notification_outbox, which is what the dispatcher writes.
 * RLS restricts the table to the recipient, so the scoping here is the
 * database's, not a `.eq()` that could be forgotten.
 */

/**
 * How an event is presented in the feed.
 *
 * The outbox stores an event_key and a jsonb payload, not display strings:
 * a notification written months ago should render in today's wording, and
 * the dispatcher has no business knowing about icons. Anything not listed
 * falls through to a neutral system entry rather than being dropped, so a new
 * event type added server-side is visible before this map catches up.
 */
const PRESENTERS: Record<
  string,
  (p: Record<string, unknown>) => { title: string; body: string; href: string; icon: Notification["icon"] }
> = {
  booking_confirmed: (p) => ({
    title: `Booking confirmed — ${str(p.property_title) ?? "your stay"}`,
    body: `Reference ${str(p.booking_ref) ?? "pending"}. Check-in ${str(p.check_in) ?? "to be confirmed"}.`,
    href: p.booking_ref ? `/trips/${str(p.booking_ref)}` : "/trips",
    icon: "booking",
  }),
  booking_cancelled: (p) => ({
    title: `Booking cancelled — ${str(p.property_title) ?? "your stay"}`,
    body: str(p.reason) ?? "Any refund due is on its way back to you.",
    href: p.booking_ref ? `/trips/${str(p.booking_ref)}` : "/trips",
    icon: "alert",
  }),
  booking_updates: (p) => ({
    title: `Change to your booking — ${str(p.property_title) ?? "your stay"}`,
    body: str(p.summary) ?? "Open the trip to see what changed.",
    href: p.booking_ref ? `/trips/${str(p.booking_ref)}` : "/trips",
    icon: "booking",
  }),
  checkin_reminder: (p) => ({
    title: `${str(p.city) ?? "Your stay"} check-in in ${num(p.days) ?? "a few"} days`,
    body: str(p.note) ?? "Your check-in instructions are on the trip page.",
    href: p.booking_ref ? `/trips/${str(p.booking_ref)}` : "/trips",
    icon: "booking",
  }),
  message_received: (p) => ({
    title: `${str(p.sender_name) ?? "Your host"} replied`,
    body: str(p.preview) ?? "Open the conversation to read it.",
    href: p.thread_id ? `/messages/${str(p.thread_id)}` : "/messages",
    icon: "message",
  }),
  payment_succeeded: (p) => ({
    title: "Payment received",
    body: `We've taken ${str(p.amount) ?? "your payment"} for ${str(p.property_title) ?? "your stay"}.`,
    href: p.booking_ref ? `/bookings/${str(p.booking_ref)}/receipt` : "/trips",
    icon: "payout",
  }),
  refund_issued: (p) => ({
    title: "Refund on its way",
    body: `${str(p.amount) ?? "Your refund"} is heading back to your card.`,
    href: p.booking_ref ? `/bookings/${str(p.booking_ref)}/receipt` : "/trips",
    icon: "payout",
  }),
  payout_sent: (p) => ({
    title: "Payout sent",
    body: `${str(p.amount) ?? "Your payout"} is on its way to your bank.`,
    href: "/host/finance",
    icon: "payout",
  }),
  review_request: (p) => ({
    title: `How was ${str(p.property_title) ?? "your stay"}?`,
    body: "Leave a review — it closes in 14 days.",
    href: p.booking_ref ? `/trips/${str(p.booking_ref)}/review` : "/reviews",
    icon: "review",
  }),
};

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);

/** Turn an event key into something readable when no presenter exists yet. */
function fallback(eventKey: string) {
  return {
    title: eventKey.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()),
    body: "Open My Current Hotel to see the details.",
    href: "/trips",
    icon: "system" as const,
  };
}

export const getMyNotifications = cache(async (): Promise<Notification[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("notification_outbox")
    .select("id, user_id, event_key, payload, read_at, created_at, channel")
    /**
     * The in-app feed, not the email queue.
     *
     * Every notification is written once per channel. Without this filter the
     * feed shows each event twice — once for the email that was sent and once
     * for the entry meant to be read here.
     */
    .eq("channel", "in_app")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error("getMyNotifications:", describeDbError(error));
    return [];
  }

  return (data ?? []).map((row) => {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    const present = PRESENTERS[row.event_key as string];
    const view = present ? present(payload) : fallback(row.event_key as string);

    return {
      // bigint in Postgres; the UI treats every id as an opaque string.
      id: String(row.id),
      userId: row.user_id as string,
      eventKey: row.event_key as string,
      ...view,
      readAt: (row.read_at as string | null) ?? undefined,
      createdAt: row.created_at as string,
    };
  });
});

/** Just the badge number, for the nav. */
export const getMyUnreadNotificationCount = cache(async (): Promise<number> => {
  const supabase = await createClient();

  /**
   * `.limit(1)` instead of `head: true`.
   *
   * `head: true` sends an HTTP HEAD, which by definition carries no response
   * body — so when PostgREST refused this with
   *
   *     403  42501  permission denied for table notification_outbox
   *
   * supabase-js had nothing to parse and handed back an error object with
   * every field empty. The log read `""`, and a missing GRANT (0052) looked
   * indistinguishable from no error at all.
   *
   * The count still comes from the `Content-Range` header and is exact; the
   * limit means at most one row crosses the wire. One row is a cheap price
   * for an error that can identify itself.
   */
  const { count, error } = await supabase
    .from("notification_outbox")
    .select("id", { count: "exact" })
    .eq("channel", "in_app")
    .is("read_at", null)
    .limit(1);

  if (error) {
    console.error("getMyUnreadNotificationCount:", describeDbError(error));
    return 0;
  }

  return count ?? 0;
});

/**
 * A user's stored notification preferences.
 *
 * Returned as event_key → channel → enabled, which is the shape the
 * preferences form holds in state. A missing row means "never configured"
 * and the form falls back to the default for that event and channel — the
 * same rule app.enqueue_notification applies when deciding whether to send.
 */
export const getMyNotificationPrefs = cache(
  async (): Promise<Record<string, Record<string, boolean>>> => {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("notification_preferences")
      .select("event_key, channel, enabled")
      .limit(1000);

    if (error) {
      console.error("getMyNotificationPrefs:", describeDbError(error));
      return {};
    }

    const out: Record<string, Record<string, boolean>> = {};
    for (const row of data ?? []) {
      const key = row.event_key as string;
      out[key] ??= {};
      out[key][row.channel as string] = Boolean(row.enabled);
    }
    return out;
  },
);

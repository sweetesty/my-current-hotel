import "server-only";

import { createServiceClient } from "@/lib/supabase/server";
import { emailConfigured, sendEmail } from "@/server/email/send";
import {
  bookingChangeDecided,
  bookingConfirmed,
  genericNotification,
  hostNewBooking,
  hostWelcomeEmail,
  welcomeEmail,
} from "@/server/email/templates";

/**
 * Draining notification_outbox — the work itself, with no HTTP around it.
 *
 * This lived inside the cron route, so the only way to send a queued message
 * was an authenticated HTTP request to ourselves. Every action that wanted to
 * notify somebody had to make a loopback call carrying CRON_SECRET, which
 * meant: a secret that had to be set for ordinary notifications to work at
 * all, a round trip through the network stack to reach code in the same
 * process, and a silent failure whenever that secret was missing — exactly
 * what was happening.
 *
 * A function call has none of those failure modes. The route still exists for
 * a scheduler to call, and still checks its secret, but it is now a thin
 * wrapper around this.
 */

export type DrainResult =
  | { ok: true; claimed: number; sent: number; failed: number; skipped: number }
  | { ok: false; reason: string };

const BATCH_SIZE = 25;
const MAX_ATTEMPTS = 5;

/**
 * Constant-time secret comparison.
 *
 * A plain `===` leaks the secret one character at a time to anyone who can
 * measure response timing. Same reasoning as the Paystack webhook.
 */

export async function drainNotificationOutbox(): Promise<DrainResult> {
  if (!emailConfigured()) {
    // Reported rather than silently succeeding: a dispatcher that always says
    // "ok" while sending nothing is worse than one that fails visibly.
    return { ok: false, reason: "Email is not configured. Set RESEND_API_KEY." };
  }

  const db = createServiceClient();

  const { data: pending, error } = await db
    .from("notification_outbox")
    .select("id, user_id, channel, event_key, payload, attempts")
    .is("sent_at", null)
    .is("failed_at", null)
    .eq("channel", "email")
    .lt("attempts", MAX_ATTEMPTS)
    .lte("scheduled_for", new Date().toISOString())
    .order("created_at", { ascending: true })
    .limit(BATCH_SIZE);

  if (error) {
    console.error("[dispatch] could not read outbox:", error.message);
    return { ok: false, reason: "Could not read the outbox." };
  }

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of pending ?? []) {
    /**
     * Claim BEFORE sending.
     *
     * Incrementing attempts first means a crash between send and bookkeeping
     * costs at most one duplicate email, rather than an infinite loop of
     * them. Over-counting a retry is cheap; resending forever is not.
     */
    await db
      .from("notification_outbox")
      .update({ attempts: (row.attempts ?? 0) + 1 })
      .eq("id", row.id);

    // The recipient's address is NOT in the payload — it is on the auth user.
    // Reading it here keeps the queue free of personal data.
    const { data: authUser } = await db.auth.admin.getUserById(row.user_id as string);
    const to = authUser?.user?.email;

    if (!to) {
      await db
        .from("notification_outbox")
        .update({ failed_at: new Date().toISOString(), last_error: "No email address on file." })
        .eq("id", row.id);
      skipped++;
      continue;
    }

    const payload = (row.payload ?? {}) as Record<string, unknown>;

    /**
     * Hydrate from the booking rather than from the queue row.
     *
     * app.enqueue_notification() writes only a title, body, link and
     * reference — enough for an in-app notification, nowhere near enough for
     * a confirmation email, which needs the property, dates, guest count and
     * total. Reading them here rather than widening the payload has two
     * advantages: no personal data sits in the queue, and the email reflects
     * the booking as it is NOW rather than as it was when queued.
     */
    const context = await hydrate(db, payload.booking_ref as string | undefined, row.user_id as string);

    const message = render(row.event_key as string, to, payload, context);

    const result = await sendEmail(message);

    if (result.ok) {
      await db
        .from("notification_outbox")
        .update({ sent_at: new Date().toISOString(), last_error: null })
        .eq("id", row.id);
      sent++;
      continue;
    }

    failed++;

    /**
     * A non-retryable failure is marked failed immediately rather than left
     * to burn through MAX_ATTEMPTS. An unverified sending domain will not fix
     * itself by being retried four more times.
     */
    await db
      .from("notification_outbox")
      .update({
        last_error: result.error,
        ...(result.retryable ? {} : { failed_at: new Date().toISOString() }),
      })
      .eq("id", row.id);
  }

  return { ok: true, claimed: pending?.length ?? 0, sent, failed, skipped };
}


type BookingContext = {
  bookingRef: string;
  propertyTitle: string;
  city: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number;
  totalFormatted: string;
  guestName: string;
  hostName: string;
  /** True when the RECIPIENT is the host rather than the guest. */
  recipientIsHost: boolean;
} | null;

/** Everything a booking email needs, in one query. */
async function hydrate(
  db: ReturnType<typeof createServiceClient>,
  bookingRef: string | undefined,
  recipientId: string,
): Promise<BookingContext> {
  if (!bookingRef) return null;

  const { data, error } = await db
    .from("bookings")
    .select(
      `booking_ref, check_in, check_out, nights, adults, children,
       total_minor, listing_currency, host_id,
       properties ( city, property_translations ( locale, title ) ),
       guest:profiles!bookings_guest_id_fkey ( display_name ),
       host:profiles!bookings_host_id_fkey ( display_name )`,
    )
    .eq("booking_ref", bookingRef)
    .maybeSingle();

  if (error || !data) {
    console.error(`[dispatch] could not hydrate ${bookingRef}:`, error?.message);
    return null;
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const row = data as any;
  const translations = row.properties?.property_translations ?? [];
  const text = translations.find((t: any) => t.locale === "en") ?? translations[0] ?? {};

  return {
    bookingRef: row.booking_ref,
    propertyTitle: text.title ?? "your stay",
    city: row.properties?.city ?? "",
    checkIn: row.check_in,
    checkOut: row.check_out,
    nights: row.nights ?? 0,
    guests: (row.adults ?? 0) + (row.children ?? 0),
    // Minor units → major, with the currency code. Not Intl here: an email
    // has no locale to format against, and "NGN 145,000.00" is unambiguous in
    // a way a bare symbol is not.
    totalFormatted: `${row.listing_currency} ${((row.total_minor ?? 0) / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`,
    guestName: row.guest?.display_name ?? "your guest",
    hostName: row.host?.display_name ?? "your host",
    recipientIsHost: row.host_id === recipientId,
  };
}

/**
 * Queue row → an email.
 *
 * Falls back to a generic template whenever the booking could not be
 * hydrated or the event has no dedicated template, so a new event type sends
 * something plain rather than nothing at all.
 */
function render(
  eventKey: string,
  to: string,
  payload: Record<string, unknown>,
  context: BookingContext,
) {
  const str = (key: string, fallback = "") => (payload[key] as string) ?? fallback;

  if (eventKey === "booking_confirmed" && context) {
    /**
     * Guest or host is decided by comparing the RECIPIENT against the
     * booking's host_id, not by a flag in the payload. The same event is
     * enqueued twice — once per party — and a flag would be one more thing
     * for the settlement RPC to get wrong.
     */
    return context.recipientIsHost
      ? hostNewBooking({
          hostEmail: to,
          guestEmail: to,
          guestName: context.guestName,
          bookingRef: context.bookingRef,
          propertyTitle: context.propertyTitle,
          city: context.city,
          checkIn: context.checkIn,
          checkOut: context.checkOut,
          nights: context.nights,
          guests: context.guests,
          totalFormatted: context.totalFormatted,
        })
      : bookingConfirmed({
          guestEmail: to,
          guestName: context.guestName,
          bookingRef: context.bookingRef,
          propertyTitle: context.propertyTitle,
          city: context.city,
          checkIn: context.checkIn,
          checkOut: context.checkOut,
          nights: context.nights,
          guests: context.guests,
          totalFormatted: context.totalFormatted,
          hostName: context.hostName,
        });
  }

  /**
   * A date change the host answered.
   *
   * The money comes from the PAYLOAD, not from hydrate(). By the time this
   * sends, the booking has already been updated to the new dates and the new
   * total — so the booking row can no longer say what the change cost. Only
   * the payload, written inside the same transaction as the decision, still
   * holds the before-and-after.
   */
  if (eventKey === "change_accepted" || eventKey === "change_declined") {
    const accepted = eventKey === "change_accepted";
    const num = (key: string) => Number(payload[key] ?? 0);

    return bookingChangeDecided({
      to,
      guestName: context?.guestName ?? "there",
      bookingRef: str("booking_ref", context?.bookingRef ?? ""),
      propertyTitle: context?.propertyTitle ?? "your stay",
      accepted,
      oldCheckIn: str("old_check_in"),
      oldCheckOut: str("old_check_out"),
      newCheckIn: str("new_check_in", context?.checkIn ?? ""),
      newCheckOut: str("new_check_out", context?.checkOut ?? ""),
      deltaMinor: num("delta_minor"),
      oldTotalMinor: num("old_total_minor"),
      newTotalMinor: num("new_total_minor"),
      currency: str("currency", "NGN"),
      decisionNote: str("decision_note") || null,
    });
  }

  /**
   * The two welcomes.
   *
   * Neither needs a booking, so they are matched before hydrate() has any
   * bearing — a new user has no reservations to hydrate from, and falling
   * through to the generic template would send them a bare title and body.
   */
  if (eventKey === "welcome") {
    return welcomeEmail({ to,  name: str("name", "there") });
  }

  if (eventKey === "host_welcome") {
    return hostWelcomeEmail({ to, name: str("name", "there") });
  }

  return genericNotification({
    to,
    title: str("title", "Update from My Current Hotel"),
    body: str("body", ""),
    link: str("link") || undefined,
  });
}

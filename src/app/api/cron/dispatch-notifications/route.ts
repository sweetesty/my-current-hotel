import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";

import { createServiceClient } from "@/lib/supabase/server";
import { emailConfigured, sendEmail } from "@/server/email/send";
import { bookingConfirmed, genericNotification, hostNewBooking } from "@/server/email/templates";

/**
 * Drains notification_outbox.
 *
 * app.enqueue_notification() has written rows since 0008 and nothing ever read
 * them, so no confirmation, receipt or host alert has ever been sent. This is
 * the missing half.
 *
 * WHY AN OUTBOX rather than sending inline from the settlement RPC:
 * a booking that commits must have a confirmation, and an email provider that
 * is slow or down must not roll back a payment. Writing the intent in the same
 * transaction as the state change, then delivering separately, is the only
 * arrangement where both hold.
 *
 * Invoked by a scheduler (Vercel Cron or pg_cron calling out). Idempotent:
 * only unsent rows are claimed, and each is marked before delivery is
 * attempted so a crash mid-batch cannot resend the same email forever.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Bounded so one invocation cannot run past the platform's timeout. */
const BATCH_SIZE = 25;
const MAX_ATTEMPTS = 5;

/**
 * Constant-time secret comparison.
 *
 * A plain `===` leaks the secret one character at a time to anyone who can
 * measure response timing. Same reasoning as the Paystack webhook.
 */
function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;

  // No secret configured: allow only in development, never in production. An
  // unauthenticated dispatcher is an open email relay.
  if (!secret) return process.env.NODE_ENV !== "production";

  const header = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;

  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!emailConfigured()) {
    // Reported rather than silently succeeding: a cron job that always says
    // "ok" while sending nothing is worse than one that fails visibly.
    return NextResponse.json(
      { ok: false, reason: "Email is not configured. Set RESEND_API_KEY." },
      { status: 503 },
    );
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
    return NextResponse.json({ error: "Could not read the outbox." }, { status: 500 });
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

  return NextResponse.json({ ok: true, claimed: pending?.length ?? 0, sent, failed, skipped });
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

  return genericNotification({
    to,
    title: str("title", "Update from My Current Hotel"),
    body: str("body", ""),
    link: str("link") || undefined,
  });
}

import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";

import { drainNotificationOutbox } from "@/server/notifications/dispatch";

/**
 * A scheduler's way in to the notification dispatcher.
 *
 * The work itself now lives in server/notifications/dispatch.ts and is called
 * directly by whatever just happened — a settled payment, an accepted change
 * — so an ordinary notification no longer depends on this route, on a secret
 * being configured, or on the app being able to make an HTTP request to
 * itself. Those were three ways for a receipt to go unsent, and all three
 * were silent.
 *
 * This endpoint remains as the safety net: retries, anything enqueued by the
 * database alone, and anything a nudge missed because the process died.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Constant-time secret comparison.
 *
 * A plain `===` leaks the secret one character at a time to anyone who can
 * measure response timing. Same reasoning as the Paystack webhook.
 */
function authorized(request: NextRequest): boolean {
  /**
   * The service-role key, NOT a CRON_SECRET.
   *
   * A dedicated cron secret meant a new environment variable that somebody
   * had to generate, paste into the host and keep in step with the database
   * — exactly the by-hand setup this was supposed to stop needing, and it
   * was asked for twice not to come back.
   *
   * The caller is Postgres, scheduled by pg_cron. It already holds a
   * credential this app already knows: the service-role key. Reusing it adds
   * no new secret, nothing to configure and nothing to rotate separately,
   * and it is strictly stronger than a hand-made string — anyone holding it
   * could reach the database directly anyway, so it grants nothing extra.
   */
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;

  /**
   * No key configured: allowed in development, refused in production.
   *
   * The dispatcher sends email to real addresses, so an unauthenticated
   * endpoint in production is an open relay — someone could drain and
   * re-trigger the queue at will.
   */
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

  const result = await drainNotificationOutbox();

  return NextResponse.json(result, { status: result.ok ? 200 : 503 });
}

/**
 * POST, for the database's scheduler.
 *
 * pg_net offers http_get and http_post; the job uses http_post because that
 * is what carries an Authorization header cleanly. This route exported only
 * GET, so every scheduled call came back 405 and the outbox kept filling —
 * the second reason notifications were not sending, hiding behind the first.
 *
 * The same work either way: draining a queue is not a read, whatever the
 * verb says.
 */
export const POST = GET;

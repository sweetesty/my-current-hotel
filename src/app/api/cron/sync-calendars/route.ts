import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";

import { blockedDates, isPublicAddress } from "@/lib/ical";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * Pulls every connected external calendar and blocks the dates they report.
 *
 * Without this, `ical_feeds` was a table hosts could write to and nothing ever
 * read — the form said "dates booked elsewhere will be blocked here" and
 * nothing would have been. Cross-platform double-booking is the failure this
 * whole feature exists to prevent, and it surfaces as two guests arriving for
 * the same room.
 *
 * A LIMITATION, stated rather than hidden: a block applies to the room TYPE,
 * because that is what unit_calendar and the quote path key on. For a host
 * with four identical rooms where only one is booked on Airbnb, this
 * over-blocks. Mapping an external listing to a single instance needs the
 * feed to carry that mapping, which it does not today.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";

  const header = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;

  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/* -------------------------------------------------------------------------- */

async function fetchFeed(rawUrl: string): Promise<string> {
  const url = new URL(rawUrl);
  if (url.protocol !== "https:") throw new Error("Feed must be served over https");

  const resolved = await lookup(url.hostname, { all: true });
  if (resolved.length === 0) throw new Error("Could not resolve that address");

  // EVERY resolved address must be acceptable. Checking only the first would
  // let a host publish one public A record alongside a private one.
  for (const entry of resolved) {
    if (!isPublicAddress(entry.address)) {
      throw new Error("That address is not reachable from the internet");
    }
  }

  const response = await fetch(url, {
    // A redirect is a second URL that was never checked — following one would
    // walk straight past every guard above.
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    headers: { Accept: "text/calendar, text/plain" },
  });

  if (!response.ok) throw new Error(`Calendar returned HTTP ${response.status}`);

  const text = await response.text();
  // A calendar for one room is kilobytes. Anything this size is either not a
  // calendar or is not worth blocking the job on.
  if (text.length > 2_000_000) throw new Error("That calendar is too large to read");
  return text;
}

/* -------------------------------------------------------------------------- */

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = createServiceClient();

  const { data: feeds, error } = await db
    .from("ical_feeds")
    .select("id, url")
    .eq("direction", "import")
    .eq("is_active", true);

  if (error) {
    console.error("sync-calendars: could not list feeds:", error.message);
    return NextResponse.json({ error: "Could not list feeds" }, { status: 500 });
  }

  let synced = 0;
  let failed = 0;

  for (const feed of feeds ?? []) {
    if (!feed.url) continue;

    try {
      const dates = blockedDates(await fetchFeed(feed.url));

      const { error: applyError } = await db.rpc("apply_ical_blocks", {
        p_feed_id: feed.id,
        p_dates: dates,
      });
      if (applyError) throw new Error(applyError.message);

      synced++;
    } catch (cause) {
      /**
       * One broken feed must not stop the others.
       *
       * The error is written to the feed so the host can see WHICH calendar
       * stopped working. A sync that fails silently leaves them believing
       * they are protected from double-booking when they are not.
       */
      failed++;
      const message = cause instanceof Error ? cause.message : "Unknown error";
      console.error(`sync-calendars: feed ${feed.id}:`, message);
      await db.rpc("record_ical_error", { p_feed_id: feed.id, p_error: message });
    }
  }

  return NextResponse.json({ feeds: feeds?.length ?? 0, synced, failed });
}

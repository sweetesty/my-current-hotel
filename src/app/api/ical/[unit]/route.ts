import { NextResponse } from "next/server";

import { createServiceClient } from "@/lib/supabase/server";

/**
 * The calendar feed other platforms read.
 *
 * The channels page has been telling hosts to paste
 *
 *     {site}/api/ical/{unitId}.ics
 *
 * into Airbnb and Booking.com since it was written. Nothing served that path.
 * Every host who followed those instructions connected a feed that returns
 * 404 — so the other platform silently learned nothing, kept selling the
 * dates, and the host believed they were protected from double-booking.
 *
 * ANONYMOUS BY NECESSITY. Airbnb fetches this with no credentials of ours,
 * so it cannot require a session. What makes that acceptable is the payload:
 * busy periods and nothing else. No guest name, no reference, no price, no
 * number of people. Somebody holding the URL learns when the place is
 * occupied, which is what they need and all they get.
 *
 * Served with the SERVICE client for the same reason — there is no session
 * to read RLS against, and the query is deliberately narrow.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** How far ahead to publish. A year is what the other platforms expect. */
const HORIZON_DAYS = 365;

function stamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
}

/** YYYY-MM-DD → YYYYMMDD, the DATE form iCal uses for all-day events. */
function icalDate(iso: string): string {
  return iso.replace(/-/g, "");
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Consecutive busy nights → one event each.
 *
 * A VEVENT per night would be technically correct and produce 365 events for
 * a popular room; every importer handles ranges, and a range is also what a
 * human sees if they open the file.
 */
function toRanges(dates: string[]): { start: string; end: string }[] {
  const sorted = [...dates].sort();
  const ranges: { start: string; end: string }[] = [];

  for (const date of sorted) {
    const last = ranges[ranges.length - 1];

    if (last && addDays(last.end, 0) === date) {
      // DTEND is exclusive in iCal, so it advances one past the last night.
      last.end = addDays(date, 1);
    } else {
      ranges.push({ start: date, end: addDays(date, 1) });
    }
  }

  return ranges;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ unit: string }> },
) {
  const { unit } = await params;

  // The advertised URL ends in .ics; the id is what precedes it.
  const unitId = unit.replace(/\.ics$/i, "");

  if (!/^[0-9a-f-]{36}$/i.test(unitId)) {
    return new NextResponse("Not found", { status: 404 });
  }

  const db = createServiceClient();

  const from = new Date().toISOString().slice(0, 10);
  const to = addDays(from, HORIZON_DAYS);

  /**
   * Fully-booked nights only.
   *
   * p_rooms = 1 asks "is there at least one room left", so the result is the
   * nights when there is not — which is exactly what "busy" means to the
   * platform reading this. A six-room unit with one booking is not busy, and
   * publishing it as such would block five sellable rooms elsewhere.
   */
  const { data, error } = await db.rpc("unit_blocked_dates", {
    p_unit_id: unitId,
    p_from: from,
    p_to: to,
    p_rooms: 1,
  });

  if (error) {
    console.error(`ical export ${unitId}:`, error.message);
    return new NextResponse("Calendar unavailable", { status: 503 });
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const dates = ((data ?? []) as any[]).map((d) =>
    typeof d === "string" ? d : (d.unit_blocked_dates as string),
  );

  const now = stamp(new Date());

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//My Current Hotel//Availability//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  for (const [i, range] of toRanges(dates).entries()) {
    lines.push(
      "BEGIN:VEVENT",
      // Stable per unit and date so a re-import updates rather than duplicates.
      `UID:${unitId}-${icalDate(range.start)}-${i}@mycurrenthotel.com`,
      `DTSTAMP:${now}`,
      `DTSTART;VALUE=DATE:${icalDate(range.start)}`,
      `DTEND;VALUE=DATE:${icalDate(range.end)}`,
      // The conventional summary for a blocked period. No guest, no reference.
      "SUMMARY:Unavailable",
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");

  // CRLF: RFC 5545 requires it, and some importers are strict about it.
  const body = lines.join("\r\n") + "\r\n";

  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${unitId}.ics"`,
      /**
       * A short cache, not none.
       *
       * Platforms poll every 15–60 minutes and some poll far harder. Five
       * minutes keeps a freshly-taken booking propagating quickly while
       * stopping an aggressive importer from running this query continuously.
       */
      "Cache-Control": "public, max-age=300",
    },
  });
}

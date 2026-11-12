import { NextResponse, type NextRequest } from "next/server";

import { getMyReservations } from "@/server/queries/bookings";
import { getMyPropertyMap } from "@/server/queries/properties";
import { getPublicProfiles, requireMyProfile } from "@/server/queries/profiles";

/**
 * Reservation export, as CSV.
 *
 * A route handler, not a page — "Export" should hand you a file, not navigate
 * you somewhere that then offers a download. Reservations are what hosts
 * reconcile against their own books at tax time, so this needs to be a real
 * file with real numbers, not a screen to copy from.
 *
 * Scoped to the signed-in host's own bookings. A host must never be able to
 * export another host's reservations by changing a parameter — there is
 * deliberately no host id in the query string to change.
 */

/** RFC 4180: quote every field, and double any quote inside it. */
function csvCell(value: string | number | null | undefined) {
  const s = value == null ? "" : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

const COLUMNS = [
  "reference",
  "status",
  "payment_status",
  "property",
  "unit",
  "guest",
  "guests",
  "check_in",
  "check_out",
  "nights",
  "currency",
  "guest_total",
  "your_payout",
  "booked_at",
  "cancelled_at",
  "cancellation_reason",
] as const;

/**
 * Real reservations, not fixtures.
 *
 * This read bookingsForHost(currentHost.id) from the demo dataset, so the
 * file a host downloaded to reconcile against their own books described
 * somebody who does not exist. It is the worst possible place for sample
 * data: a CSV looks authoritative, opens in a spreadsheet, and gets filed.
 *
 * getMyReservations reads through RLS as the signed-in host, which is also
 * why there is still no host id in the query string to tamper with.
 */
export async function GET(request: NextRequest) {
  await requireMyProfile();
  const { searchParams } = new URL(request.url);

  const from = searchParams.get("from");
  const to = searchParams.get("to");

  const [propertyMap, all] = await Promise.all([getMyPropertyMap(), getMyReservations()]);
  const guestMap = await getPublicProfiles(all.map((b) => b.guestId));

  let rows = all;

  // Inclusive on both ends: a host asking for "January" means the 31st too.
  if (from) rows = rows.filter((b) => b.checkIn >= from);
  if (to) rows = rows.filter((b) => b.checkIn <= to);

  rows = [...rows].sort((a, b) => a.checkIn.localeCompare(b.checkIn));

  const lines = [COLUMNS.join(",")];

  for (const b of rows) {
    const property = propertyMap[b.propertyId];
    const unit = property?.units.find((u) => u.id === b.unitId);
    const guest = guestMap[b.guestId];

    lines.push(
      [
        csvCell(b.ref),
        csvCell(b.status),
        csvCell(b.paymentStatus),
        csvCell(property?.title),
        csvCell(unit?.name),
        csvCell(guest?.displayName),
        csvCell(b.adults + b.children + b.infants),
        csvCell(b.checkIn),
        csvCell(b.checkOut),
        csvCell(b.nights),
        csvCell(b.currency),
        // Major units with two decimals. Minor units would be correct but
        // every spreadsheet would read 14500000 as fourteen million naira.
        csvCell((b.totalMinor / 100).toFixed(2)),
        csvCell((b.hostPayoutMinor / 100).toFixed(2)),
        csvCell(b.createdAt),
        csvCell(b.cancelledAt),
        csvCell(b.cancellationReason),
      ].join(","),
    );
  }

  const stamp = new Date().toISOString().slice(0, 10);

  return new NextResponse(
    // BOM first: without it Excel reads UTF-8 as the local codepage and mangles
    // every non-ASCII character — including ₦.
    "﻿" + lines.join("\r\n"),
    {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="reservations-${stamp}.csv"`,
        // Contains personal data; never let a proxy or the browser keep it.
        "Cache-Control": "no-store, private",
      },
    },
  );
}

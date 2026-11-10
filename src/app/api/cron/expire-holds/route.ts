import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";

import { createServiceClient } from "@/lib/supabase/server";

/**
 * Expires stale booking holds.
 *
 * BELT AND BRACES. The authoritative schedule is pg_cron inside Postgres
 * (migration 0008, every minute), so holds still expire if the application is
 * down or mid-deploy — which is exactly when you least want inventory stuck.
 *
 * This exists because vercel.json already scheduled the path and the route did
 * not exist, so every invocation was a 404 in the cron log. A scheduled job
 * pointing at nothing is worse than no job: it looks covered.
 *
 * Safe to run alongside pg_cron. expire_stale_holds() only touches rows whose
 * hold_expires_at has passed, so a second caller finding nothing is the
 * normal, expected outcome.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 30;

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

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = createServiceClient();
  const { data, error } = await db.rpc("expire_stale_holds");

  if (error) {
    console.error("[holds] expire_stale_holds failed:", error.message);
    return NextResponse.json({ error: "Could not expire holds." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, expired: data ?? 0 });
}

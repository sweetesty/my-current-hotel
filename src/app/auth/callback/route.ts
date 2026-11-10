import { NextResponse, type NextRequest } from "next/server";

import { createClient } from "@/lib/supabase/server";

/**
 * Email confirmation and OAuth landing point.
 *
 * Supabase sends the user here with a one-time `code`. Exchanging it sets the
 * session cookies server-side, which is the only reason the rest of the app can
 * use httpOnly cookies instead of localStorage.
 *
 * Reached by GET from an email client, so it must be safe to prefetch or
 * double-click: the code is single-use, and a second exchange simply fails and
 * lands on the error page rather than corrupting anything.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/trips";

  /**
   * Open-redirect guard. `next` arrives in a URL anyone can craft and put in
   * front of a user; without this, //evil.example or https://evil.example
   * would send them off-site carrying the trust of our domain. Only
   * same-origin absolute paths are allowed.
   */
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/trips";

  if (!code) {
    return NextResponse.redirect(`${origin}/sign-in?error=missing_code`);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    // Expired or already-used link. Generic reason: the page should not
    // distinguish "wrong code" from "expired code" for a visitor.
    return NextResponse.redirect(`${origin}/sign-in?error=link_invalid`);
  }

  return NextResponse.redirect(`${origin}${safeNext}`);
}

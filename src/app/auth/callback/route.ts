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

  /**
   * Record which device this actually is.
   *
   * The exchange above runs on the SERVER, so GoTrue stamps the session with
   * our user agent — the literal string "node" — and the Active sessions card
   * then described somebody's own browser as "Server or script". On a screen
   * whose job is "is anybody else signed in to my account?", that reads as an
   * intruder.
   *
   * This request was made by the browser following Google's redirect, so the
   * header here is genuinely theirs. See 0048.
   *
   * Deliberately not awaited for its result's sake, and failure is swallowed:
   * a missing device label is cosmetic, and refusing to complete a sign-in
   * over it would be absurd.
   */
  const userAgent = request.headers.get("user-agent");
  if (userAgent) {
    const { error: deviceError } = await supabase.rpc("record_session_device", {
      p_user_agent: userAgent,
      p_ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    });
    if (deviceError) console.warn("record_session_device:", deviceError.message);
  }

  return NextResponse.redirect(`${origin}${safeNext}`);
}

import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";

/**
 * Where every link in an auth EMAIL lands.
 *
 * WHY THIS EXISTS ALONGSIDE /auth/callback
 *
 * /auth/callback handles the OAuth code exchange: Google sends the user back
 * with `?code=`, which is a query parameter and therefore reaches the server.
 *
 * Email links are different. Supabase's default `{{ .ConfirmationURL }}`
 * points at its own /verify endpoint, which redirects with the session in the
 * URL FRAGMENT — `#access_token=…`. A fragment is never sent to a server by
 * any browser. So the callback saw no code at all and bounced the user to
 * /sign-in?error=missing_code: a sign-in link that arrives, looks right, and
 * does nothing.
 *
 * It would also have undone the cookie design. A fragment token can only be
 * picked up by client JavaScript and kept in localStorage, which is readable
 * by any script on the page — the entire reason this app keeps sessions in
 * httpOnly cookies written by the server.
 *
 * The templates now send `{{ .TokenHash }}` to this route instead, and
 * verifyOtp exchanges it here, server-side, setting the same cookies as a
 * password sign-in.
 */

export const dynamic = "force-dynamic";

/** The link types an email can carry. Anything else is not ours. */
const TYPES = new Set<EmailOtpType>([
  "signup",
  "magiclink",
  "recovery",
  "invite",
  "email_change",
  "email",
]);

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);

  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = searchParams.get("next") ?? "/trips";

  /**
   * Open-redirect guard, same as the OAuth callback.
   *
   * `next` arrives in a URL anybody can put in front of a user. Without this,
   * //evil.example carries our domain's trust off-site — and does it at the
   * exact moment the user has just authenticated, which is the worst possible
   * moment.
   */
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/trips";

  if (!tokenHash || !type || !TYPES.has(type)) {
    return NextResponse.redirect(`${origin}/sign-in?error=link_invalid`);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });

  if (error) {
    /**
     * Expired, already used, or not a real token — all answered identically.
     * Distinguishing them tells someone holding a stolen link which kind of
     * stolen link they have.
     */
    return NextResponse.redirect(`${origin}/sign-in?error=link_invalid`);
  }

  /**
   * A password reset goes to the reset screen, not to the destination.
   *
   * verifyOtp has just signed them in, so sending them onward would leave
   * someone who clicked "reset my password" logged in with the old password
   * still set — and the link they clicked is now spent.
   */
  if (type === "recovery") {
    return NextResponse.redirect(`${origin}/reset-password`);
  }

  return NextResponse.redirect(`${origin}${safeNext}`);
}

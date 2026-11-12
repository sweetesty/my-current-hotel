import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Middleware does exactly three things:
 *
 *   1. refreshes the Supabase session cookie so a rotated token is persisted
 *   2. performs a COARSE redirect for signed-out users on private routes
 *   3. sets security headers
 *
 * It is explicitly NOT the authorization boundary. It does not read roles and
 * it does not decide who may see what — RLS does that, in the database, where
 * it cannot be bypassed by a crafted request. Treating middleware as the gate
 * is how products end up with an admin API that is wide open the moment someone
 * calls it directly.
 */

const PRIVATE_PREFIXES = [
  "/trips",
  "/wishlists",
  "/messages",
  "/notifications",
  "/account",
  "/host",
  "/admin",
  "/book",
  "/bookings",
];

const AUTH_PAGES = ["/sign-in", "/sign-up", "/forgot-password"];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  // Revalidates the token and rotates it if needed. Must run before any
  // redirect decision, or a user with an expiring token gets bounced to sign-in
  // on a request that would have refreshed perfectly well.
  const { data: { user } } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isPrivate = PRIVATE_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );

  if (!user && isPrivate) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    // Preserve intent so the user lands where they were going, not on a home page.
    url.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }

  if (user && AUTH_PAGES.includes(pathname)) {
    const url = request.nextUrl.clone();
    /**
     * Home, not Trips.
     *
     * Every default in the auth flow pointed at /trips, so signing in — or
     * merely opening the sign-in page while already signed in — landed on
     * "Nothing booked yet". For a new account that is the first screen of the
     * whole product: an empty list, reporting the obvious, on a site they
     * have not been shown yet. The home page has the search on it.
     *
     * This is the redirect that actually governs it: middleware runs before
     * the sign-in form's own logic, so changing the form alone changed
     * nothing. An explicit ?next= still wins.
     */
    url.pathname = request.nextUrl.searchParams.get("next") ?? "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  /**
   * A fresh nonce per request.
   *
   * crypto.randomUUID() is cryptographically random, which is the only
   * property that matters here — a guessable nonce is no better than
   * 'unsafe-inline'.
   *
   * It has to travel on the REQUEST headers, because that is where the
   * renderer reads it from (headers() in the root layout) to stamp onto the
   * scripts Next injects. Setting it only on the response would give the
   * browser a policy naming a nonce that appears on nothing.
   */
  const nonce = crypto.randomUUID().replace(/-/g, "");

  const csp = contentSecurityPolicy(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  /**
   * Next reads the nonce out of the CSP header on the REQUEST, and uses it to
   * stamp every script it injects. Without this line the response policy
   * names a nonce that appears on nothing, and the browser blocks Next's own
   * bootstrap — a blank page rather than a hardened one.
   */
  requestHeaders.set("Content-Security-Policy", csp);

  const withNonce = NextResponse.next({ request: { headers: requestHeaders } });

  // Carry over any auth cookies the Supabase client set while refreshing.
  for (const cookie of response.cookies.getAll()) {
    withNonce.cookies.set(cookie);
  }

  applySecurityHeaders(withNonce, csp);
  return withNonce;
}

function applySecurityHeaders(response: NextResponse, csp: string) {
  const headers = response.headers;

  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(self), payment=(self), interest-cohort=()",
  );

  if (process.env.NODE_ENV === "production") {
    headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains; preload",
    );
  }

  headers.set("Content-Security-Policy", csp);
  return response;
}

/**
 * Content Security Policy.
 *
 * script-src is NONCE-based. A fresh nonce is minted per request in
 * middleware, set on both the request and response CSP headers, and Next
 * stamps it onto every script it injects. There is no 'unsafe-inline' on
 * script-src, so an injected <script> without the nonce does not execute —
 * which is the single control that turns most XSS from a breach into a
 * blocked request.
 *
 * style-src DOES still allow 'unsafe-inline', and that is a deliberate,
 * narrower trade. Tailwind and Next both emit inline style attributes during
 * hydration, and a nonce cannot cover a style ATTRIBUTE — only a <style>
 * element. Removing it would need every dynamic style moved into classes.
 * Inline CSS cannot execute JavaScript, so the realistic risk is restyling
 * (defacement, a convincing overlay) rather than code execution.
 *
 * `frame-ancestors 'none'` and `object-src 'none'` are the two that actually
 * stop clickjacking and legacy plugin injection, and both are strict here.
 */
function contentSecurityPolicy(nonce: string) {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      /**
       * strict-dynamic lets a nonced script load further scripts without each
       * one needing its own nonce. Next's bootstrap script is nonced; the
       * chunks it then pulls in inherit trust from it.
       *
       * Browsers that honour strict-dynamic IGNORE host allow-lists, so the
       * Paystack and Google entries below are dead weight there. They are kept
       * for older browsers that ignore strict-dynamic and fall back to the
       * list — dropping them would break payments on those.
       */
      "'strict-dynamic'",
      // Paystack's inline checkout and its fraud/device fingerprint script.
      "https://js.paystack.co",
      "https://checkout.paystack.com",
      // Google Maps JS loads further chunks from these at runtime.
      "https://maps.googleapis.com",
      "https://maps.gstatic.com",
      ...(process.env.NODE_ENV === "development" ? ["'unsafe-eval'"] : []),
    ],
    // Workers: MapLibre's tile parser is served from our own origin, and
    // blob: is required because MapLibre may wrap it.
    "worker-src": ["'self'", "blob:"],
    "child-src": ["'self'", "blob:"],
    // See the note above: 'unsafe-inline' here is about style ATTRIBUTES,
    // which no nonce can cover. Lower risk than the script-src equivalent.
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "img-src": [
      "'self'",
      "data:",
      "blob:",
      "https://images.unsplash.com",
      "https://plus.unsplash.com",
      "https://*.supabase.co",
      // Raster map tiles.
      "https://*.basemaps.cartocdn.com",
      "https://*.cartocdn.com",
      // Google Maps tiles, sprites and Street View imagery.
      "https://maps.googleapis.com",
      "https://maps.gstatic.com",
      "https://*.googleapis.com",
      "https://*.ggpht.com",
      "https://streetviewpixels-pa.googleapis.com",
    ],
    "font-src": ["'self'", "data:"],
    "connect-src": [
      "'self'",
      "https://*.supabase.co",
      "wss://*.supabase.co",
      "https://api.paystack.co",
      "https://basemaps.cartocdn.com",
      "https://*.basemaps.cartocdn.com",
      "https://maps.googleapis.com",
      "https://*.googleapis.com",
      "https://*.sentry.io",
      ...(process.env.NODE_ENV === "development" ? ["ws://localhost:*", "http://localhost:*"] : []),
    ],
    // Paystack renders 3-D Secure in an iframe.
    "frame-src": ["'self'", "https://checkout.paystack.com", "https://*.paystack.co"],
    "form-action": ["'self'", "https://checkout.paystack.com"],
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
  };

  if (process.env.NODE_ENV === "production") {
    directives["upgrade-insecure-requests"] = [];
  }

  return Object.entries(directives)
    .map(([key, values]) => (values.length ? `${key} ${values.join(" ")}` : key))
    .join("; ");
}

export const config = {
  matcher: [
    /**
     * Everything except static assets and images.
     *
     * `maplibre` is excluded deliberately: the map's Web Worker is fetched from
     * /maplibre/ and running auth middleware on a 500KB worker request on every
     * map load is pure waste.
     */
    "/((?!_next/static|_next/image|favicon.ico|maplibre|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?)$).*)",
  ],
};

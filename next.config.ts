import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * Cache Components is off while the data layer is still sample-backed.
   * Several surfaces (search, calendar, dashboards) read request-time state and
   * would each need an explicit cache boundary before they did anything useful.
   * Revisit once queries move to Supabase.
   */
  cacheComponents: false,

  // Fail the production build on a type error rather than shipping it.
  // (Next 16 lints via `next lint` / the flat config, not through next.config.)
  typescript: { ignoreBuildErrors: false },

  // Don't advertise the framework version to anyone scanning for CVEs.
  poweredByHeader: false,

  // Trailing-slash inconsistency creates duplicate URLs for the same page,
  // which splits SEO signal between them.
  trailingSlash: false,

  images: {
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "plus.unsplash.com" },
      // Supabase Storage, once listing photos are hosted there.
      { protocol: "https", hostname: "*.supabase.co" },
    ],
    formats: ["image/avif", "image/webp"],
    // Matches the breakpoints in the design system, so the browser is never
    // handed a candidate it cannot use.
    deviceSizes: [420, 640, 768, 1024, 1280, 1536, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 192, 256, 384],
    // Listing photography rarely changes; a long TTL cuts transform cost
    // sharply without risking staleness, since paths are content-addressed.
    minimumCacheTTL: 60 * 60 * 24 * 30,
    // An SVG from a host upload is a script execution vector.
    dangerouslyAllowSVG: false,
  },

  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },

  async headers() {
    return [
      {
        // Security headers are also set in middleware, which covers dynamic
        // responses. These cover static assets, which middleware skips.
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-DNS-Prefetch-Control", value: "on" },
        ],
      },
      {
        // Fingerprinted build output: cache forever.
        source: "/_next/static/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        // The MapLibre worker is version-synced by scripts/sync-maplibre-worker.mjs
        // and 500KB, so it is worth caching hard.
        source: "/maplibre/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800, immutable" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
      {
        // Never let a proxy or browser cache an authenticated API response.
        source: "/api/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store, no-cache, must-revalidate" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },

  async redirects() {
    return [
      // Legacy/guessable paths people type by hand.
      { source: "/login", destination: "/sign-in", permanent: true },
      { source: "/register", destination: "/sign-up", permanent: true },
      { source: "/signup", destination: "/sign-up", permanent: true },
      { source: "/listings/:slug", destination: "/rooms/:slug", permanent: true },
      { source: "/property/:slug", destination: "/rooms/:slug", permanent: true },
      { source: "/dashboard", destination: "/trips", permanent: false },
    ];
  },
};

export default nextConfig;

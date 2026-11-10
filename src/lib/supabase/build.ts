import "server-only";

import { createClient } from "@supabase/supabase-js";

import type { Database } from "./types";

/**
 * Cookie-less Supabase client, for build-time code.
 *
 * generateStaticParams, sitemap generation and any other build step runs
 * WITHOUT an HTTP request. The normal server client reads cookies to resolve
 * the session, so calling it there throws:
 *
 *   Route /rooms/[slug] used `cookies()` inside `generateStaticParams`
 *
 * This carries the anon key and no session, so every query runs as an
 * anonymous visitor. That is a feature rather than a limitation: build-time
 * code should only ever enumerate what the public can see. If a build step
 * needs more than that, it is prerendering something it should not.
 *
 * NOT a replacement for the server client at request time — it has no session,
 * so it cannot see anything belonging to a signed-in user.
 */
export function createBuildClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        // No session to persist or refresh, and nothing to read a token from.
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  );
}

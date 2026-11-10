"use client";

import { createBrowserClient } from "@supabase/ssr";

import type { Database } from "./types";


/**
 * Browser client.
 *
 * Carries the anon key, which is public by design. It is safe in a bundle ONLY
 * because Row Level Security is enabled and forced on every table — the key
 * grants the right to *ask*, not the right to *see*. If RLS were ever disabled
 * on a table, this key would become a full read of it.
 *
 * Tokens live in httpOnly cookies written by the server, never in localStorage.
 * That is the difference between a contained XSS and a full account takeover.
 */
let browserClient: ReturnType<typeof createBrowserClient<Database>> | undefined;

export function createClient() {
  // One instance per tab, so realtime subscriptions and auth state stay in sync.
  browserClient ??= createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
  return browserClient;
}

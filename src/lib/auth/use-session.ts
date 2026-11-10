"use client";

import * as React from "react";

import { createClient } from "@/lib/supabase/client";

export type ClientSession = {
  userId: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  roles: string[];
  isHost: boolean;
  isAdmin: boolean;
};

type State =
  | { status: "loading"; session: null }
  | { status: "ready"; session: ClientSession | null };

/**
 * Who is signed in, for CHROME ONLY — which menu entries to render, whose name
 * to show in the avatar.
 *
 * This is not an authorization check and must never be treated as one. The
 * boundaries are the segment layouts (src/app/host/(dashboard)/layout.tsx,
 * src/app/admin/layout.tsx) and Row Level Security. Hiding a menu item stops a
 * confusing dead end; it does not stop anybody, because anyone can type the URL.
 *
 * Read on the client rather than passed down from the root layout on purpose:
 * calling cookies() in the root layout would opt every page into dynamic
 * rendering and throw away the static generation on the homepage and the
 * ten prerendered room pages. The cost is that the header renders signed-out
 * for one frame before hydration, which `status` exposes so the caller can
 * show a placeholder instead of a flash.
 */
export function useSession(): State {
  const [state, setState] = React.useState<State>({ status: "loading", session: null });

  React.useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    async function read() {
      // getClaims() verifies the JWT signature and returns the custom claims
      // minted by app.custom_access_token(). getUser() would authenticate the
      // user but return app_roles as undefined — the roles are token state,
      // not database state.
      const { data, error } = await supabase.auth.getClaims();
      if (cancelled) return;

      if (error || !data?.claims?.sub) {
        setState({ status: "ready", session: null });
        return;
      }

      const claims = data.claims as Record<string, unknown>;
      const roles = (Array.isArray(claims.app_roles) ? claims.app_roles : []) as string[];

      const { data: profile } = await supabase
        .from("profiles")
        .select("display_name, avatar_path")
        .eq("id", claims.sub as string)
        .maybeSingle();
      if (cancelled) return;

      setState({
        status: "ready",
        session: {
          userId: claims.sub as string,
          email: (claims.email as string) ?? "",
          displayName: profile?.display_name ?? (claims.email as string) ?? "",
          avatarUrl: profile?.avatar_path ?? null,
          roles,
          isHost: roles.includes("host"),
          isAdmin: roles.some((r) => r.startsWith("admin_")),
        },
      });
    }

    void read();

    // Sign-in, sign-out and token refresh all land here, so the header updates
    // without a reload — including when another tab signs out.
    const { data: sub } = supabase.auth.onAuthStateChange(() => void read());

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  return state;
}

"use client";

import * as React from "react";

import { avatarUrl } from "@/lib/storage";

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
      // getClaims() verifies the JWT signature and returns whatever custom
      // claims the access token carries.
      const { data, error } = await supabase.auth.getClaims();
      if (cancelled) return;

      if (error || !data?.claims?.sub) {
        setState({ status: "ready", session: null });
        return;
      }

      const claims = data.claims as Record<string, unknown>;

      /**
       * The claim first, the TABLE second — the fourth place this was wrong.
       *
       * app_roles is minted by an access-token hook nobody configured, so
       * this was [] for everyone and any client-side UI gated on a role
       * rendered as if the viewer had none. The comment above used to assert
       * that "roles are token state, not database state"; they are database
       * state that was supposed to be cached in the token and never was.
       *
       * RLS on user_roles allows reading your own rows, so this works from
       * the browser and still cannot return anybody else's.
       */
      let roles = (Array.isArray(claims.app_roles) ? claims.app_roles : []) as string[];

      const [{ data: profile }, { data: roleRows }] = await Promise.all([
        supabase
          .from("profiles")
          .select("display_name, avatar_path")
          .eq("id", claims.sub as string)
          .maybeSingle(),
        roles.length === 0
          ? supabase
              .from("user_roles")
              .select("role")
              .eq("user_id", claims.sub as string)
              .is("revoked_at", null)
          : Promise.resolve({ data: null }),
      ]);

      if (roles.length === 0 && roleRows) {
        roles = roleRows.map((row) => row.role as string);
      }
      if (cancelled) return;

      setState({
        status: "ready",
        session: {
          userId: claims.sub as string,
          email: (claims.email as string) ?? "",
          displayName: profile?.display_name ?? (claims.email as string) ?? "",
          /**
           * A PATH is stored, not a URL — the third place this has caught us
           * out, after profiles.ts and properties.ts.
           *
           * lib/storage.ts is safe to import here: it reads
           * NEXT_PUBLIC_SUPABASE_URL, which Next inlines into the client
           * bundle at build time, and it passes absolute URLs through so
           * seeded profiles still render.
           */
          avatarUrl: avatarUrl(profile?.avatar_path) || null,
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

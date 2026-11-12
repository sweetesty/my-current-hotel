import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import type { UserRole } from "@/lib/data/types";

/**
 * Session and authorization helpers for Server Components and Server Actions.
 *
 * IMPORTANT: none of this is the security boundary. RLS is. These helpers exist
 * so a page can render the right thing and redirect sensibly — if every one of
 * them were deleted, the app would become unusable, not insecure.
 */

export type Session = {
  userId: string;
  email: string;
  roles: UserRole[];
  accountStatus: string;
  isHost: boolean;
  isAdmin: boolean;
  mfaVerified: boolean;
};

/**
 * `cache()` dedupes this across one render pass, so a layout and three nested
 * components asking "who is this?" costs one call, not four.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const supabase = await createClient();

  /**
   * getClaims(), not getSession(), and not getUser() alone.
   *
   * getSession() reads the cookie and trusts it — never acceptable on a server
   * that renders authorization-relevant UI.
   *
   * getUser() revalidates, but it returns the user RECORD from the auth server.
   * The roles we need are custom claims minted by app.custom_access_token()
   * into the JWT itself, and they do NOT appear on that record — app_metadata
   * is database state, not token state. Reading roles from user.app_metadata
   * silently yields [] for everyone, which fails closed but locks out every
   * legitimate host and admin.
   *
   * getClaims() verifies the token's signature (asymmetric where the project
   * uses JWT signing keys, falling back to a getUser() round trip otherwise)
   * and hands back the verified payload, custom claims included.
   */
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) return null;

  const claims = data.claims as Record<string, unknown>;
  const userId = claims.sub as string | undefined;
  if (!userId) return null;

  /**
   * The claim first, the TABLE second.
   *
   * app_roles is minted by a custom access token hook — which was never
   * configured on this project. So this array was empty for everyone,
   * always: session.isAdmin was false for the only admin_super on the
   * platform, session.isHost false for every host, and every requireRole()
   * check failed. Granting a role in user_roles changed nothing anywhere.
   *
   * The same gap existed in the database (app.roles(), fixed in 0074), which
   * is why the admin screens showed almost nothing — both halves of the
   * authorization system were reading a claim nobody writes.
   *
   * public.user_roles is where roles are granted, revoked and audited, so it
   * is the truth; the claim is a cache of it. Falling back costs one query on
   * requests where the claim is absent, and means a revocation takes effect
   * immediately rather than whenever the token next rotates.
   *
   * This is not a weakening: the lookup is keyed on the sub of a
   * signature-verified token. A caller still cannot choose their own roles.
   */
  /**
   * The TABLE is the authority, always — not only when the claim is empty.
   *
   * This read the claim and fell back to user_roles only if it came back
   * empty. That holds while no token carries app_roles. The moment one does,
   * the claim is a snapshot taken when the token was minted, and roles
   * granted since are invisible until it refreshes — up to an hour later.
   *
   * It showed up as: an applicant is approved, the page correctly says "you
   * are approved to host", and the button next to it bounces them straight
   * back because the guard behind it still reads `host` as absent. The grant
   * had happened; the token predated it. A non-empty stale claim is worse
   * than an empty one, because it suppresses the only thing that would have
   * corrected it.
   *
   * Not a weakening: the lookup is keyed on the sub of a signature-verified
   * token, and RLS on user_roles only lets somebody read their own. A caller
   * still cannot choose their own roles. It is one indexed read, and
   * getSession is cached per request.
   */
  const { data: roleRows } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .is("revoked_at", null);

  const fromTable = (roleRows ?? []).map((row) => row.role as UserRole);

  /**
   * The claim is kept as a fallback for the opposite failure: if the read
   * above is refused or errors, a signed claim is better than no roles at
   * all, which would log an admin out of their own console.
   */
  const roles: UserRole[] =
    fromTable.length > 0
      ? fromTable
      : ((Array.isArray(claims.app_roles) ? claims.app_roles : []) as UserRole[]);

  const accountStatus = (claims.account_status as string) ?? "active";

  // Assurance level 2 means a second factor was actually presented for this
  // session, not merely enrolled.
  const mfaVerified = claims.aal === "aal2";

  return {
    userId,
    email: (claims.email as string) ?? "",
    roles,
    accountStatus,
    isHost: roles.includes("host"),
    isAdmin: roles.some((r) => r.startsWith("admin_")),
    mfaVerified,
  };
});

/* ------------------------------------------------------------------ guards */

export async function requireSession(next?: string): Promise<Session> {
  const session = await getSession();
  if (!session) {
    redirect(next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in");
  }
  if (session.accountStatus === "suspended") {
    redirect("/account/suspended");
  }
  return session;
}

export async function requireRole(role: UserRole | UserRole[], next?: string): Promise<Session> {
  const session = await requireSession(next);
  const wanted = Array.isArray(role) ? role : [role];

  if (!wanted.some((r) => session.roles.includes(r))) {
    /**
     * Hosting is applied for, not self-service (0092).
     *
     * This used to send them straight into onboarding, which was right when
     * become_host() granted the role on request. Now that an admin decides,
     * that route walks somebody through twelve steps and refuses them at the
     * end — so they go to the application instead.
     */
    if (wanted.includes("host")) redirect("/host/apply");

    /**
     * 404, not 403, for admin routes. A 403 confirms the route exists and that
     * somebody somewhere has access to it. Not found reveals nothing.
     */
    if (wanted.some((r) => r.startsWith("admin_"))) {
      const { notFound } = await import("next/navigation");
      notFound();
    }

    redirect("/");
  }

  return session;
}

export async function requireHost(next?: string) {
  return requireRole("host", next);
}

/**
 * Admin routes additionally require a verified second factor. An admin session
 * is the highest-value credential on the platform; a password alone is not
 * enough to hold it.
 */
export async function requireAdmin(
  level: "any" | "moderator" | "finance" | "super" = "any",
  next?: string,
): Promise<Session> {
  const wanted: UserRole[] =
    level === "any"
      ? ["admin_support", "admin_moderator", "admin_finance", "admin_super"]
      : level === "moderator"
        ? ["admin_moderator", "admin_super"]
        : level === "finance"
          ? ["admin_finance", "admin_super"]
          : ["admin_super"];

  const session = await requireRole(wanted, next);

  if (!session.mfaVerified && process.env.NODE_ENV === "production") {
    redirect("/account/security?enrol=mfa&reason=admin");
  }

  return session;
}

/** Non-redirecting variant, for conditional UI. */
export async function hasRole(role: UserRole | UserRole[]) {
  const session = await getSession();
  if (!session) return false;
  const wanted = Array.isArray(role) ? role : [role];
  return wanted.some((r) => session.roles.includes(r));
}

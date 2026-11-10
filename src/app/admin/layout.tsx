import { requireAdmin } from "@/lib/auth/session";

/**
 * Authorization gate for the admin console.
 *
 * requireAdmin() calls notFound() rather than redirecting on a role failure: a
 * 403 would confirm the route exists and that somebody has access to it. A
 * non-admin gets the same 404 they would get for a typo.
 *
 * Level is "any" here — the console shell is visible to every admin tier.
 * Individual sections tighten it further (finance pages call
 * requireAdmin("finance"), config calls requireAdmin("super")), because a
 * support admin must not be able to read payout records or change commission.
 *
 * In production this additionally requires a verified second factor. See
 * requireAdmin() in src/lib/auth/session.ts.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin("any", "/admin");
  return <>{children}</>;
}

import { requireHost } from "@/lib/auth/session";

/**
 * Authorization gate for the host dashboard.
 *
 * middleware.ts only answers "is anyone signed in?" — it deliberately does not
 * read roles, because that would cost a database round trip on every request.
 * The role check belongs here, where it runs once per navigation into the
 * segment.
 *
 * This is a route GROUP, so the URLs are unchanged: (dashboard)/calendar still
 * serves /host/calendar. The grouping exists so /host/onboarding stays OUTSIDE
 * the gate — requireHost() redirects a non-host there, and if onboarding were
 * also guarded that redirect would loop.
 *
 * None of this is the security boundary. RLS is. A guest who defeated this
 * check would reach a dashboard that renders nothing, because every query
 * behind it is filtered by auth.uid().
 */
export default async function HostDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireHost("/host");
  return <>{children}</>;
}

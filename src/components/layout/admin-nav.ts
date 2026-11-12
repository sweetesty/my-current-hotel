import type { NavGroup } from "./dashboard-shell";
import { createClient } from "@/lib/supabase/server";

/**
 * The admin sidebar, counted from the database.
 *
 * Every badge here was computed from the demo fixtures in @/lib/data —
 * properties.ts, bookings.ts, finance.ts, users.ts. So the console reported
 * "Listing approvals 1 · Host verification 3 · Bookings 2 · Payments 1" on a
 * platform where those numbers were whatever the seed files happened to
 * contain. A real queue could fill up while the sidebar sat at zero, and the
 * numbers never moved no matter what an admin did.
 *
 * A wrong number beside a review queue is worse than none: it either hides
 * work or invents it. These are real counts now, read at request time, and a
 * query that fails shows no badge rather than a guess.
 *
 * head: true so no rows come back — only the counts.
 *
 * Icons are lucide-react NAMES — see the note on NavItem in dashboard-shell.
 */
export async function adminNav(): Promise<NavGroup[]> {
  const supabase = await createClient();

  const [
    listings,
    verifications,
    hostBookings,
    held,
    transfers,
    openDisputes,
  ] = await Promise.all([
    supabase.from("properties").select("id", { count: "exact", head: true })
      .eq("status", "pending_review"),
    supabase.from("profiles").select("id", { count: "exact", head: true })
      .eq("identity_status", "pending"),
    supabase.from("bookings").select("id", { count: "exact", head: true })
      .eq("status", "pending_host"),
    supabase.from("payouts").select("id", { count: "exact", head: true })
      .eq("status", "on_hold"),
    supabase.from("booking_transfer_claims").select("id", { count: "exact", head: true })
      .eq("status", "pending"),
    supabase.from("disputes").select("id", { count: "exact", head: true })
      .not("status", "in", "(closed,resolved_guest,resolved_host)"),
  ]);

  /**
   * Zero is a real answer and shows nothing; a failed query shows nothing
   * either. Both are better than a number nobody can trust.
   */
  const badge = (result: { count: number | null }) => result.count || undefined;

  const pendingListings = badge(listings);
  const pendingVerifications = badge(verifications);
  const pendingHostBookings = badge(hostBookings);
  const heldPayouts = badge(held);
  const pendingTransfers = badge(transfers);
  const disputesOpen = badge(openDisputes);

  return [
    {
      items: [
        { href: "/admin", label: "Operations", icon: "LayoutDashboard", exact: true },
        { href: "/admin/analytics", label: "Analytics", icon: "BarChart3" },
      ],
    },
    {
      heading: "Moderation",
      items: [
        {
          href: "/admin/moderation/listings",
          label: "Listing approvals",
          icon: "FileSearch",
          badge: pendingListings,
        },
        {
          href: "/admin/users/verification",
          label: "Host verification",
          icon: "BadgeCheck",
          badge: pendingVerifications,
        },
        /*
         * "Host applications" used to sit here, beside "Host verification".
         *
         * Two entries, one decision. The onboarding sends a person's identity
         * documents and their property together, so approving the documents
         * IS approving them to host — and setIdentityStatusAction now decides
         * the application alongside the identity. Leaving both in the sidebar
         * invited an admin to answer the same question twice, in two places,
         * and to have the answers disagree.
         *
         * The route still exists for the history of decisions; it is simply
         * not a second queue to work through.
         */
        { href: "/admin/users", label: "Users", icon: "Users", exact: true },
        { href: "/admin/properties", label: "All properties", icon: "Home" },
      ],
    },
    {
      heading: "Operations",
      items: [
        {
          href: "/admin/bookings",
          label: "Bookings",
          icon: "CalendarCheck",
          badge: pendingHostBookings,
        },
        { href: "/admin/finance", label: "Payments", icon: "Banknote", exact: true, badge: heldPayouts },
        {
          /**
           * Bank transfers waiting on a person.
           *
           * No badge count here yet: it would need a query, and this module is
           * still a synchronous function built from fixture imports. A wrong
           * number beside a review queue is worse than none — it either hides
           * work or invents it.
           */
          href: "/admin/finance/transfers",
          label: "Bank transfers",
          icon: "Receipt",
          badge: pendingTransfers,
        },
        {
          /**
           * Charges the provider confirms that we never settled.
           *
           * Normally empty, and worth a permanent place anyway: the one time
           * it was not, the detection mechanism was the guest.
           */
          href: "/admin/finance/reconcile",
          label: "Reconciliation",
          icon: "ShieldCheck",
        },
        {
          href: "/admin/finance/disputes",
          label: "Disputes",
          icon: "AlertTriangle",
          badge: disputesOpen,
        },
      ],
    },
    {
      heading: "Platform",
      items: [
        { href: "/admin/config", label: "Configuration", icon: "Settings" },
        { href: "/admin/config/countries", label: "Markets", icon: "Globe" },
        { href: "/admin/audit", label: "Audit log", icon: "ScrollText" },
      ],
    },
  ];
}

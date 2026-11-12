import type { NavGroup } from "./dashboard-shell";
import { bookings } from "@/lib/data/bookings";
import { disputes, payouts } from "@/lib/data/finance";
import { properties } from "@/lib/data/properties";
import { users } from "@/lib/data/users";

/** Icons are lucide-react NAMES — see the note on NavItem in dashboard-shell. */
export function adminNav(): NavGroup[] {
  const pendingListings = properties.filter((p) => p.status === "pending_review").length;
  const pendingVerifications = users.filter((u) => u.identityStatus === "pending").length;
  const openDisputes = disputes.filter(
    (d) => !["closed", "resolved_guest", "resolved_host"].includes(d.status),
  ).length;
  const heldPayouts = payouts.filter((p) => p.status === "on_hold").length;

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
        {
          // Deciding who may host at all. Hosting stopped being self-service
          // in 0092, so without this queue the role can only be granted by
          // running SQL by hand.
          href: "/admin/hosts",
          label: "Host applications",
          icon: "UserCheck",
        },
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
          badge: bookings.filter((b) => b.status === "pending_host").length,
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
          badge: openDisputes,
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

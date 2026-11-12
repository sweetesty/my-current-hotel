import type { NavGroup } from "./dashboard-shell";
import { bookingsForHost } from "@/lib/data/bookings";
import { threadsForUser } from "@/lib/data/messaging";
import { propertiesByHost } from "@/lib/data/properties";
import { reviewsForHost } from "@/lib/data/reviews";

/** Icons are lucide-react NAMES — see the note on NavItem in dashboard-shell. */
export function hostNav(hostId: string): NavGroup[] {
  const pendingRequests = bookingsForHost(hostId).filter((b) => b.status === "pending_host").length;
  const unread = threadsForUser(hostId).filter((t) => t.unreadFor.includes(hostId)).length;
  const needsAttention = propertiesByHost(hostId).filter((p) =>
    ["changes_requested", "draft"].includes(p.status),
  ).length;
  const unanswered = reviewsForHost(hostId).filter((r) => !r.response).length;

  return [
    {
      items: [
        { href: "/host", label: "Overview", icon: "LayoutDashboard", exact: true },
        { href: "/host/calendar", label: "Calendar", icon: "CalendarDays" },
        { href: "/host/reservations", label: "Reservations", icon: "Users", badge: pendingRequests },
        {
          /**
           * Date changes a guest is waiting on.
           *
           * No badge yet: the count needs a query and this module is still a
           * synchronous function over fixture imports. A wrong number beside a
           * queue is worse than none — it either hides work or invents it.
           */
          href: "/host/changes",
          label: "Date changes",
          icon: "CalendarSync",
        },
        { href: "/host/inbox", label: "Messages", icon: "MessageSquare", badge: unread },
      ],
    },
    {
      heading: "Your properties",
      items: [
        { href: "/host/listings", label: "Listings", icon: "Home", badge: needsAttention },
        { href: "/host/reviews", label: "Reviews", icon: "Star", badge: unanswered },
        { href: "/host/insights", label: "Insights", icon: "BarChart3" },
      ],
    },
    {
      heading: "Money",
      items: [
        { href: "/host/earnings", label: "Earnings", icon: "Wallet", exact: true },
        { href: "/host/earnings/payouts", label: "Payouts", icon: "Banknote" },
        { href: "/host/earnings/transactions", label: "Transactions", icon: "Receipt" },
      ],
    },
    {
      heading: "Account",
      items: [{ href: "/host/settings", label: "Settings", icon: "Settings" }],
    },
  ];
}

import type { TabItem } from "./mobile-tab-bar";
import { bookingsForHost } from "@/lib/data/bookings";
import { disputes } from "@/lib/data/finance";
import { threadsForUser, unreadCount } from "@/lib/data/messaging";
import { properties } from "@/lib/data/properties";

/**
 * Mobile tab manifests.
 *
 * Four or five items, never more — the bar is the width of a thumb's reach, and
 * a sixth target makes every one of them too narrow to hit reliably. These are
 * the highest-frequency destinations per role; everything else stays in the
 * drawer.
 */

export function guestTabs(userId: string): TabItem[] {
  return [
    { href: "/search", label: "Search", icon: "Search" },
    { href: "/trips", label: "Trips", icon: "Plane" },
    { href: "/wishlists", label: "Saved", icon: "Heart" },
    { href: "/messages", label: "Inbox", icon: "MessageSquare", badge: unreadCount(userId) },
    { href: "/account", label: "Account", icon: "User", exact: true },
  ];
}

export function hostTabs(hostId: string): TabItem[] {
  const pending = bookingsForHost(hostId).filter((b) => b.status === "pending_host").length;
  const unread = threadsForUser(hostId).filter((t) => t.unreadFor.includes(hostId)).length;

  return [
    { href: "/host", label: "Today", icon: "LayoutDashboard", exact: true },
    { href: "/host/calendar", label: "Calendar", icon: "CalendarDays" },
    { href: "/host/reservations", label: "Bookings", icon: "Users", badge: pending },
    { href: "/host/inbox", label: "Inbox", icon: "MessageSquare", badge: unread },
    { href: "/host/earnings", label: "Earnings", icon: "Wallet", exact: true },
  ];
}

export function adminTabs(): TabItem[] {
  const pendingListings = properties.filter((p) => p.status === "pending_review").length;
  const openDisputes = disputes.filter(
    (d) => !["closed", "resolved_guest", "resolved_host"].includes(d.status),
  ).length;

  return [
    { href: "/admin", label: "Ops", icon: "LayoutDashboard", exact: true },
    {
      href: "/admin/moderation/listings",
      label: "Approvals",
      icon: "FileSearch",
      badge: pendingListings,
    },
    { href: "/admin/users", label: "Users", icon: "Users", exact: true },
    { href: "/admin/finance", label: "Payments", icon: "Banknote", exact: true },
    {
      href: "/admin/finance/disputes",
      label: "Disputes",
      icon: "AlertTriangle",
      badge: openDisputes,
    },
  ];
}

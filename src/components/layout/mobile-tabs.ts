import type { TabItem } from "./mobile-tab-bar";

/**
 * Mobile tab manifests.
 *
 * Four or five items, never more — the bar is the width of a thumb's reach, and
 * a sixth target makes every one of them too narrow to hit reliably. These are
 * the highest-frequency destinations per role; everything else stays in the
 * drawer.
 *
 * Badge counts are PASSED IN, not computed here.
 *
 * They used to come from the fixture modules — `unreadCount(userId)`,
 * `bookingsForHost(hostId)`, `properties.filter(...)` — which meant the number
 * beside Inbox belonged to one hardcoded fixture person and followed every
 * real account around the app. Fixing the pages those badges point at did not
 * help, because the badges never read from them.
 *
 * Omitting a count renders no badge, which is the right default: a screen that
 * has not been migrated shows nothing rather than somebody else's figure.
 */

export function guestTabs(userId: string, badges: { messages?: number } = {}): TabItem[] {
  return [
    { href: "/search", label: "Search", icon: "Search" },
    { href: "/trips", label: "Trips", icon: "Plane" },
    { href: "/wishlists", label: "Saved", icon: "Heart" },
    { href: "/messages", label: "Inbox", icon: "MessageSquare", badge: badges.messages },
    { href: "/account", label: "Account", icon: "User", exact: true },
  ];
}

export function hostTabs(
  hostId: string,
  badges: { pendingBookings?: number; unreadMessages?: number } = {},
): TabItem[] {
  return [
    { href: "/host", label: "Today", icon: "LayoutDashboard", exact: true },
    { href: "/host/calendar", label: "Calendar", icon: "CalendarDays" },
    {
      href: "/host/reservations",
      label: "Bookings",
      icon: "Users",
      badge: badges.pendingBookings,
    },
    { href: "/host/inbox", label: "Inbox", icon: "MessageSquare", badge: badges.unreadMessages },
    { href: "/host/earnings", label: "Earnings", icon: "Wallet", exact: true },
  ];
}

export function adminTabs(
  badges: { pendingListings?: number; openDisputes?: number } = {},
): TabItem[] {
  return [
    { href: "/admin", label: "Ops", icon: "LayoutDashboard", exact: true },
    {
      href: "/admin/moderation/listings",
      label: "Approvals",
      icon: "FileSearch",
      badge: badges.pendingListings,
    },
    { href: "/admin/users", label: "Users", icon: "Users", exact: true },
    { href: "/admin/finance", label: "Payments", icon: "Banknote", exact: true },
    {
      href: "/admin/finance/disputes",
      label: "Disputes",
      icon: "AlertTriangle",
      badge: badges.openDisputes,
    },
  ];
}

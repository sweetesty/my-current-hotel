import type { NavGroup } from "./dashboard-shell";

/**
 * Counts shown beside Messages, Notifications and Reviews.
 *
 * These used to be computed inside this function from the fixture modules:
 *
 *     badge: unreadCount(userId)
 *     badge: unreadNotificationCount(userId)
 *     badge: reviewableBookings(userId).length
 *
 * which is why a brand-new account saw "Messages 1" and "Notifications 2" on
 * every single screen — the fixture data is one hardcoded person's, and the
 * sidebar is rendered by every signed-in page. Fixing /messages and
 * /notifications themselves did not touch it, because the badges never came
 * from those pages.
 *
 * They are passed in now, resolved on the server by whoever renders the
 * shell. Defaulting to zero is deliberate: a page that has not yet been
 * migrated shows no badge rather than somebody else's.
 */
export type GuestBadges = {
  messages?: number;
  notifications?: number;
  reviews?: number;
};

/** Icons are lucide-react NAMES — see the note on NavItem in dashboard-shell. */
export function guestNav(userId: string, badges: GuestBadges = {}): NavGroup[] {
  return [
    {
      items: [
        { href: "/trips", label: "Trips", icon: "Plane" },
        { href: "/wishlists", label: "Saved", icon: "Heart" },
        {
          href: "/messages",
          label: "Messages",
          icon: "MessageSquare",
          badge: badges.messages,
        },
        {
          href: "/notifications",
          label: "Notifications",
          icon: "Bell",
          badge: badges.notifications,
        },
        {
          href: "/reviews",
          label: "Reviews to write",
          icon: "Star",
          badge: badges.reviews,
        },
      ],
    },
    {
      heading: "Account",
      items: [
        { href: "/account", label: "Profile", icon: "User", exact: true },
        { href: "/account/payments", label: "Payment methods", icon: "CreditCard" },
        { href: "/account/security", label: "Login & security", icon: "Shield" },
        { href: "/account/preferences", label: "Preferences", icon: "Settings" },
      ],
    },
  ];
}

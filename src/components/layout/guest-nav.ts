import type { NavGroup } from "./dashboard-shell";
import { unreadCount, unreadNotificationCount } from "@/lib/data/messaging";
import { reviewableBookings } from "@/lib/data/reviews";

/** Icons are lucide-react NAMES — see the note on NavItem in dashboard-shell. */
export function guestNav(userId: string): NavGroup[] {
  return [
    {
      items: [
        { href: "/trips", label: "Trips", icon: "Plane" },
        { href: "/wishlists", label: "Saved", icon: "Heart" },
        { href: "/messages", label: "Messages", icon: "MessageSquare", badge: unreadCount(userId) },
        {
          href: "/notifications",
          label: "Notifications",
          icon: "Bell",
          badge: unreadNotificationCount(userId),
        },
        {
          href: "/reviews",
          label: "Reviews to write",
          icon: "Star",
          badge: reviewableBookings(userId).length,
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

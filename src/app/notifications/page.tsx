import type { Metadata } from "next";

import { NotificationsFeed } from "@/components/account/notifications-feed";
import { getMyNotifications } from "@/server/queries/notifications";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Notifications",
  robots: { index: false, follow: false },
};

/**
 * Fetches, then hands off to the interactive half.
 *
 * The page was "use client" in its entirety and read
 * `notificationsFor(currentGuest.id)` — one hardcoded fixture person. A
 * brand-new account therefore opened Notifications and found somebody else's:
 * a check-in reminder for Abuja, a reply from Fatima about Marrakech, and an
 * unread badge of 2, none of which had anything to do with the viewer.
 *
 * Reading on the server is what makes the scoping real. RLS on
 * notification_outbox restricts rows to the recipient, so the feed cannot
 * show another person's entries even if this file asked it to.
 */
export default async function Page() {
  const [user, items] = await Promise.all([requireMyProfile(), getMyNotifications()]);

  return <NotificationsFeed user={user} initialItems={items} />;
}

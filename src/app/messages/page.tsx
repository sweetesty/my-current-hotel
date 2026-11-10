import type { Metadata } from "next";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Inbox } from "@/components/messaging/inbox";
import { threadsForUser, unreadCount } from "@/lib/data/messaging";
import { currentGuest } from "@/lib/data/users";

export const metadata: Metadata = { title: "Messages", robots: { index: false, follow: false } };

type Props = { searchParams: Promise<{ thread?: string; booking?: string }> };

export default async function MessagesPage({ searchParams }: Props) {
  const { thread, booking } = await searchParams;
  const user = currentGuest;
  const threads = threadsForUser(user.id);

  const initial =
    thread ?? (booking ? threads.find((t) => t.bookingId === booking)?.id : undefined);
  const unread = unreadCount(user.id);

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="Messages"
      subtitle={
        unread > 0
          ? `${unread} unread conversation${unread === 1 ? "" : "s"}`
          : "You're all caught up"
      }
    >
      <Inbox threads={threads} currentUserId={user.id} initialThreadId={initial} />
    </DashboardShell>
  );
}

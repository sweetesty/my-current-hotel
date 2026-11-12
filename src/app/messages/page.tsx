import type { Metadata } from "next";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Inbox } from "@/components/messaging/inbox";
import { StartConversation } from "@/components/messaging/start-conversation";
import { getBookingById } from "@/server/queries/bookings";
import { getGuestBadges } from "@/server/queries/badges";
import { getMyThreads, getMyUnreadThreadCount } from "@/server/queries/messaging";
import { getThreadContext } from "@/server/queries/thread-context";
import { getPublicProfile, requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Messages", robots: { index: false, follow: false } };

type Props = {
  searchParams: Promise<{ thread?: string; booking?: string }>;
};

export default async function MessagesPage({ searchParams }: Props) {
  const { thread, booking } = await searchParams;
  const user = await requireMyProfile();
  const threads = await getMyThreads();
  // Who and what these threads are about — see getThreadContext.
  const threadContext = await getThreadContext(threads);

  /**
   * Opening a conversation that does not exist yet.
   *
   * This used to call start_thread ON PAGE LOAD and redirect into the new
   * conversation. It meant every "Message your host" click created a thread
   * whether or not anybody wrote anything — four empty conversations had
   * accumulated in the database, and they showed up in both inboxes as
   * contentless entries naming people who had never spoken.
   *
   * A conversation now begins when somebody says something. The composer
   * below collects the first message and creates the thread with it.
   */
  const existing = thread ?? threads.find((t) => t.bookingId === booking)?.id;

  const startFor =
    !existing && booking ? await getBookingById(booking) : null;
  const startWith = startFor ? await getPublicProfile(startFor.hostId) : null;

  const [unread, badges] = await Promise.all([
    getMyUnreadThreadCount(user.id),
    getGuestBadges(user.id),
  ]);

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id, { messages: badges.messages })}
      groups={guestNav(user.id, badges)}
      title="Messages"
      subtitle={
        unread > 0
          ? `${unread} unread conversation${unread === 1 ? "" : "s"}`
          : "You're all caught up"
      }
    >
      {startFor && (
        <div className="mb-5">
          <StartConversation
            bookingId={startFor.id}
            withName={startWith?.displayName ?? "your host"}
            basePath="/messages"
            subject={startFor.ref}
          />
        </div>
      )}

      <Inbox context={threadContext} threads={threads} currentUserId={user.id} initialThreadId={existing} />
    </DashboardShell>
  );
}

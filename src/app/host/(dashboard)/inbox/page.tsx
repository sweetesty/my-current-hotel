import type { Metadata } from "next";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Inbox } from "@/components/messaging/inbox";
import { StartConversation } from "@/components/messaging/start-conversation";
import { getBookingById } from "@/server/queries/bookings";
import { getPublicProfile } from "@/server/queries/profiles";
import { getMyThreads } from "@/server/queries/messaging";
import { getThreadContext } from "@/server/queries/thread-context";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Guest messages", robots: { index: false, follow: false } };

type Props = { searchParams: Promise<{ thread?: string; booking?: string }> };

export default async function HostInboxPage({ searchParams }: Props) {
  const { thread, booking } = await searchParams;
  const host = await requireMyProfile();
  const threads = await getMyThreads();
  // Who and what these threads are about — see getThreadContext.
  const threadContext = await getThreadContext(threads);

  const initial = thread ?? (booking ? threads.find((t) => t.bookingId === booking)?.id : undefined);

  /**
   * Asked to message a guest we have never spoken to.
   *
   * ?booking= only ever selected an EXISTING thread, so every "Message guest"
   * button was a dead link until the guest happened to write first. When no
   * thread matches, the composer below starts one.
   */
  const startFor = booking && !initial ? await getBookingById(booking) : null;
  const startGuest = startFor ? await getPublicProfile(startFor.guestId) : null;
  const unread = threads.filter((t) => t.unreadFor.includes(host.id)).length;

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Guest messages"
      subtitle={
        unread > 0
          ? `${unread} unread · you typically reply in ${host.responseTimeMins} minutes`
          : `All caught up · ${host.responseRatePct}% response rate`
      }
    >
      {startFor && (
        <div className="mb-5">
          <StartConversation
            bookingId={startFor.id}
            withName={startGuest?.displayName ?? "your guest"}
            basePath="/host/inbox"
            subject={startFor.ref}
          />
        </div>
      )}

      <Inbox context={threadContext}         threads={threads}
        currentUserId={host.id}
        basePath="/host/inbox"
        initialThreadId={initial}
      />
    </DashboardShell>
  );
}

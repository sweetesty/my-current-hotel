import type { Metadata } from "next";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Inbox } from "@/components/messaging/inbox";
import { getMyThreads } from "@/server/queries/messaging";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Guest messages", robots: { index: false, follow: false } };

type Props = { searchParams: Promise<{ thread?: string; booking?: string }> };

export default async function HostInboxPage({ searchParams }: Props) {
  const { thread, booking } = await searchParams;
  const host = await requireMyProfile();
  const threads = await getMyThreads();

  const initial = thread ?? (booking ? threads.find((t) => t.bookingId === booking)?.id : undefined);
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
      <Inbox
        threads={threads}
        currentUserId={host.id}
        basePath="/host/inbox"
        initialThreadId={initial}
      />
    </DashboardShell>
  );
}

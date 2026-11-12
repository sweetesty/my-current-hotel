import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Inbox } from "@/components/messaging/inbox";
import { getMyThreads, getMyUnreadThreadCount, getThreadById } from "@/server/queries/messaging";
import { getThreadContext } from "@/server/queries/thread-context";
import { requireMyProfile } from "@/server/queries/profiles";

type Props = { params: Promise<{ threadId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { threadId } = await params;
  const thread = await getThreadById(threadId);
  return {
    title: thread ? thread.subject : "Conversation not found",
    robots: { index: false, follow: false },
  };
}

/** Host side of the same addressable conversation. See /messages/[threadId]. */
export default async function HostInboxThreadPage({ params }: Props) {
  const { threadId } = await params;
  const host = await requireMyProfile();

  const thread = await getThreadById(threadId);
  if (!thread || !thread.participantIds.includes(host.id)) notFound();

  const threads = await getMyThreads();

  // Who and what these threads are about — see getThreadContext.

  const threadContext = await getThreadContext(threads);
  const unread = await getMyUnreadThreadCount(host.id);

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Inbox"
      subtitle={
        unread > 0
          ? `${unread} unread conversation${unread === 1 ? "" : "s"}`
          : "You're all caught up"
      }
    >
      <Inbox context={threadContext}         threads={threads}
        currentUserId={host.id}
        basePath="/host/inbox"
        initialThreadId={thread.id}
      />
    </DashboardShell>
  );
}

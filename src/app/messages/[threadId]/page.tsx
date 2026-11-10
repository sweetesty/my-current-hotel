import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Inbox } from "@/components/messaging/inbox";
import { threadsById, threadsForUser, unreadCount } from "@/lib/data/messaging";
import { currentGuest } from "@/lib/data/users";

type Props = { params: Promise<{ threadId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { threadId } = await params;
  const thread = threadsById[threadId];
  return {
    title: thread ? thread.subject : "Conversation not found",
    robots: { index: false, follow: false },
  };
}

/**
 * A single conversation, addressable by URL.
 *
 * Renders the same Inbox as /messages with the thread preselected, rather than
 * a separate single-thread view. On desktop the list stays beside the
 * conversation, so a deep link from a notification lands you somewhere you can
 * keep working instead of a dead end you have to navigate back out of.
 */
export default async function MessageThreadPage({ params }: Props) {
  const { threadId } = await params;
  const user = currentGuest;

  const thread = threadsById[threadId];

  // Not found and not-a-participant both 404. "That thread exists but is not
  // yours" is a disclosure about other people's conversations.
  if (!thread || !thread.participantIds.includes(user.id)) notFound();

  const threads = threadsForUser(user.id);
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
      <Inbox threads={threads} currentUserId={user.id} initialThreadId={thread.id} />
    </DashboardShell>
  );
}

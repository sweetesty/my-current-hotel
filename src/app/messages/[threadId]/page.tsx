import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Inbox } from "@/components/messaging/inbox";
import { getGuestBadges } from "@/server/queries/badges";
import { getMyThreads, getMyUnreadThreadCount } from "@/server/queries/messaging";
import { requireMyProfile } from "@/server/queries/profiles";
import { getThreadContext } from "@/server/queries/thread-context";

type Props = { params: Promise<{ threadId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { threadId } = await params;
  const threads = await getMyThreads();
  const thread = threads.find((t) => t.id === threadId);
  return {
    title: thread ? thread.subject || "Conversation" : "Conversation not found",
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

  const user = await requireMyProfile();

  /**
   * One read, filtered in memory.
   *
   * The inbox renders the whole list anyway, so fetching the single thread
   * separately would be a second query for a row already in hand. getMyThreads
   * is RLS-scoped to the caller, which is also what makes the check below
   * reliable rather than decorative — it reads from a set that cannot contain
   * anybody else's conversations.
   */
  const threads = await getMyThreads();
  const thread = threads.find((t) => t.id === threadId);

  // Not found and not-a-participant both 404. "That thread exists but is not
  // yours" is a disclosure about other people's conversations.
  if (!thread) notFound();

  const [threadContext, unread, badges] = await Promise.all([
    getThreadContext(threads),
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
      <Inbox
        context={threadContext}
        threads={threads}
        currentUserId={user.id}
        initialThreadId={thread.id}
      />
    </DashboardShell>
  );
}

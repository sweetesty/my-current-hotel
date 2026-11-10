import "server-only";

import { cache } from "react";

import type { Message, Thread } from "@/lib/data/types";
import { createClient } from "@/lib/supabase/server";

/**
 * Conversations, read from the database.
 *
 * The inbox screens still read fixtures, so a host opened their messages and
 * saw a conversation with somebody who does not exist — while the composer
 * beside it genuinely sent to the database. Two different realities on one
 * screen.
 *
 * THE COLUMN THAT MATTERS: `body_redacted`, never `body`.
 *
 * On a pre-booking thread the stored text has had phone numbers and email
 * addresses stripped. `body` holds the original and is not readable by
 * ordinary callers at all (0028) — asking for it returns 403 for everyone
 * including the sender. Selecting it here would fail outright, which is the
 * design working: there is no path that accidentally shows the unredacted
 * text.
 */

const THREAD_SELECT = `
  id, context, booking_id, property_id, subject, last_message_at, is_locked,
  thread_participants ( user_id, last_read_at ),
  messages (
    id, thread_id, sender_id, body_redacted, created_at, is_system, system_event
  )
`;

type ThreadRow = {
  id: string;
  context: string;
  booking_id: string | null;
  property_id: string | null;
  subject: string | null;
  last_message_at: string | null;
  is_locked: boolean;
  thread_participants: { user_id: string; last_read_at: string | null }[] | null;
  messages:
    | {
        id: string;
        thread_id: string;
        sender_id: string | null;
        body_redacted: string | null;
        created_at: string;
        is_system: boolean;
        system_event: string | null;
      }[]
    | null;
};

function toThread(row: ThreadRow): Thread {
  const messages: Message[] = (row.messages ?? [])
    .map((message) => ({
      id: message.id,
      threadId: message.thread_id,
      senderId: message.sender_id ?? "",
      // The redacted text IS the message as far as the application is
      // concerned. There is no fallback to `body` — it would be a 403.
      body: message.body_redacted ?? "",
      createdAt: message.created_at,
      isSystem: message.is_system,
      systemEvent: message.system_event ?? undefined,
    }))
    // PostgREST does not order a nested selection, and a conversation shown
    // out of order is unreadable.
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const participants = row.thread_participants ?? [];
  const lastMessageAt = row.last_message_at ?? messages.at(-1)?.createdAt ?? "";

  return {
    id: row.id,
    context: row.context as Thread["context"],
    bookingId: row.booking_id ?? undefined,
    propertyId: row.property_id ?? undefined,
    participantIds: participants.map((participant) => participant.user_id),
    subject: row.subject ?? "",
    lastMessageAt,
    /**
     * Unread is derived, not stored.
     *
     * A participant has unread messages when the thread moved after they last
     * read it. Storing a flag means two sources of truth for the same fact,
     * and the flag is the one that goes stale.
     */
    unreadFor: participants
      .filter(
        (participant) =>
          lastMessageAt &&
          (!participant.last_read_at || participant.last_read_at < lastMessageAt),
      )
      .map((participant) => participant.user_id),
    isLocked: row.is_locked,
    messages,
  };
}

/**
 * Every thread the signed-in user is part of, most recent first.
 *
 * Takes no userId: RLS returns only threads the caller participates in, and
 * accepting an id would invite a caller to ask about somebody else's inbox
 * and rely on a policy elsewhere to refuse.
 */
export const getMyThreads = cache(async (): Promise<Thread[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("threads")
    .select(THREAD_SELECT)
    .order("last_message_at", { ascending: false, nullsFirst: false });

  if (error) throw new Error(`getMyThreads: ${error.message}`);
  return (data ?? []).map((row) => toThread(row as unknown as ThreadRow));
});

/** One conversation. Null when it is not the caller's — the same answer as "no such thread". */
export const getThreadById = cache(async (threadId: string): Promise<Thread | null> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("threads")
    .select(THREAD_SELECT)
    .eq("id", threadId)
    .maybeSingle();

  if (error && error.code !== "PGRST116") {
    throw new Error(`getThreadById(${threadId}): ${error.message}`);
  }
  return data ? toThread(data as unknown as ThreadRow) : null;
});

/**
 * How many conversations have something new in them.
 *
 * Threads, not messages: the inbox badge answers "how many conversations need
 * me", and counting individual messages makes one chatty guest look like
 * twelve people waiting.
 */
export const getMyUnreadThreadCount = cache(async (userId: string): Promise<number> => {
  const threads = await getMyThreads();
  return threads.filter((thread) => thread.unreadFor.includes(userId)).length;
});

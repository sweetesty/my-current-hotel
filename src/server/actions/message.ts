"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * Messaging.
 *
 * The composer appended to local state and showed "Message sent" — nothing was
 * ever stored. The comment above it claimed the server redacted contact details
 * and reconciled over realtime, which described code that did not exist.
 *
 * Sending into an existing thread is one row and the policies already cover it
 * (`messages_insert`: sender must be the caller, must be in the thread, thread
 * must not be locked), so it inserts directly. Starting a conversation creates
 * three rows and has to derive the counterparty, so that goes through
 * `start_thread`.
 */

const SendInput = z.object({
  threadId: z.uuid(),
  body: z.string().trim().min(1, "Write a message first").max(5000),
});

const StartInput = z
  .object({
    propertyId: z.uuid().optional(),
    bookingId: z.uuid().optional(),
    subject: z.string().trim().max(200).optional(),
    body: z.string().trim().min(1, "Write a message first").max(5000),
  })
  .refine((v) => v.propertyId || v.bookingId, {
    message: "Pick a property or booking to message about",
  });

export type MessageResult =
  | { ok: true; message: { id: string; body: string; createdAt: string; flagged: boolean } }
  | { ok: false; error: string };

export async function sendMessageAction(input: z.infer<typeof SendInput>): Promise<MessageResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to send a message." };

  const parsed = SendInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check your message and try again." };
  }

  const limit = await rateLimit("message:send", session.userId);
  if (!limit.success) {
    return { ok: false, error: "You're sending messages very quickly. Give it a moment." };
  }

  const supabase = await createClient();

  const { data, error } = await supabase
    .from("messages")
    .insert({
      thread_id: parsed.data.threadId,
      sender_id: session.userId,
      body: parsed.data.body,
    })
    /**
     * `body_redacted`, not `body`.
     *
     * On a pre-booking thread the stored text has had contact details removed,
     * and `body` is no longer readable by ordinary callers at all (0028). The
     * sender sees the same text the recipient will — showing them their own
     * original would hide the filtering from the one person who could rewrite
     * the message.
     */
    .select("id, body_redacted, created_at, flagged")
    .single();

  if (error) {
    console.error("sendMessageAction:", error.message);
    return { ok: false, error: translate(error.message) };
  }

  revalidatePath(`/messages/${parsed.data.threadId}`);
  revalidatePath("/messages");

  return {
    ok: true,
    message: {
      id: data.id,
      body: data.body_redacted ?? "",
      createdAt: data.created_at,
      flagged: data.flagged,
    },
  };
}

export type StartThreadResult = { ok: true; threadId: string } | { ok: false; error: string };

export async function startThreadAction(
  input: z.infer<typeof StartInput>,
): Promise<StartThreadResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to send a message." };

  const parsed = StartInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check your message and try again." };
  }

  const limit = await rateLimit("message:start", session.userId);
  if (!limit.success) {
    return { ok: false, error: "You've started several conversations just now. Give it a moment." };
  }

  const supabase = await createClient();

  // Omitted rather than null: these are SQL DEFAULT NULL parameters, and the
  // generated types model them as optional.
  const { data, error } = await supabase.rpc("start_thread", {
    p_property_id: parsed.data.propertyId,
    p_booking_id: parsed.data.bookingId,
    p_subject: parsed.data.subject,
    p_body: parsed.data.body,
  });

  if (error) {
    console.error("startThreadAction:", error.message);
    return { ok: false, error: translate(error.message) };
  }

  revalidatePath("/messages");
  return { ok: true, threadId: data as string };
}

export async function markThreadReadAction(threadId: string): Promise<void> {
  const session = await getSession();
  if (!session) return;
  if (!z.uuid().safeParse(threadId).success) return;

  const supabase = await createClient();
  await supabase.rpc("mark_thread_read", { p_thread_id: threadId });
}

/** Database errors → something the sender can act on. */
function translate(message: string): string {
  if (/cannot_message_yourself/i.test(message)) {
    return "That's your own listing.";
  }
  if (/property_not_found/i.test(message)) {
    return "That listing is no longer available.";
  }
  if (/is_locked|thread_locked/i.test(message)) {
    return "This conversation has been closed.";
  }
  if (/42501|row-level security|insufficient_privilege/i.test(message)) {
    return "You can't send messages in this conversation.";
  }
  return "Your message didn't send. Try again.";
}

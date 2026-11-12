"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * Opening a conversation that does not exist yet.
 *
 * Every "Message your host" button links to /messages?booking=<id>, and that
 * page only ever LOOKED UP a thread:
 *
 *     thread ?? (booking ? threads.find((t) => t.bookingId === booking)?.id : undefined)
 *
 * So the first time a guest tried to contact anybody, the button landed them
 * on an empty inbox with no conversation and no explanation — which is the
 * worst moment for it to fail, because somebody messaging a host for the
 * first time usually has a question about a stay they are about to pay for.
 */

const Input = z.object({
  bookingId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  subject: z.string().trim().max(200).optional(),
});

export type StartThreadResult =
  | { ok: true; threadId: string }
  | { ok: false; error: string };

export async function startThreadAction(
  input: z.input<typeof Input>,
): Promise<StartThreadResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to send a message." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That conversation could not be opened." };

  /**
   * A thread needs something to be ABOUT.
   *
   * start_thread derives the other participant from the booking or the
   * listing, so with neither there is nobody to talk to — and the RPC would
   * create a thread with one participant, which is a dead end that looks like
   * a working inbox.
   */
  if (!parsed.data.bookingId && !parsed.data.propertyId) {
    return { ok: false, error: "Open a booking or a listing to start a message." };
  }

  const limit = await rateLimit("message:send", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many messages just now. Give it a moment." };
  }

  const supabase = await createClient();

  /**
   * No opening message is sent.
   *
   * p_body is left null so the thread opens empty and the guest writes the
   * first line themselves. Auto-sending "Hi, I have a question about my
   * booking" would put words in their mouth and give the host a notification
   * for a message nobody wrote.
   */
  const { data, error } = await supabase.rpc("start_thread", {
    p_booking_id: parsed.data.bookingId ?? undefined,
    p_property_id: parsed.data.propertyId ?? undefined,
    p_subject: parsed.data.subject ?? undefined,
  });

  if (error) {
    console.error("startThreadAction:", error.message);
    return { ok: false, error: "We couldn't open that conversation. Try again." };
  }

  const threadId = typeof data === "string" ? data : (data as { id?: string } | null)?.id;
  if (!threadId) return { ok: false, error: "We couldn't open that conversation. Try again." };

  revalidatePath("/messages");
  return { ok: true, threadId };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

/**
 * Marking notifications read.
 *
 * The page used to do this in React state alone, so "Mark all read" cleared
 * the list until the next refresh and the badge came straight back. Nothing
 * was ever written, because until 0045 there was no column to write to.
 */

const Input = z.object({
  /** Omitted means every unread notification the caller owns. */
  // notification_outbox.id is a bigint; the client sends them as strings.
  ids: z.array(z.coerce.number().int().positive()).max(200).optional(),
});

export type MarkReadResult = { ok: true; marked: number } | { ok: false; error: string };

export async function markNotificationsReadAction(
  input: z.input<typeof Input> = {},
): Promise<MarkReadResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to update your notifications." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Those notifications could not be updated." };

  const supabase = await createClient();

  /**
   * No user id is passed. mark_notifications_read scopes itself to auth.uid()
   * internally — see 0045 — so there is no parameter here that could be aimed
   * at another account.
   */
  const { data, error } = await supabase.rpc("mark_notifications_read", {
    p_ids: parsed.data.ids ?? undefined,
  });

  if (error) {
    console.error("markNotificationsReadAction:", error.message);
    return { ok: false, error: "We couldn't update those just now." };
  }

  revalidatePath("/notifications");
  return { ok: true, marked: (data as number | null) ?? 0 };
}

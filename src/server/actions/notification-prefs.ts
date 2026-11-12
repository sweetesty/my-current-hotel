"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";

/**
 * Which events reach somebody, and how.
 *
 * The preferences screen saved with setTimeout(600) and a success toast.
 * Nothing was stored, so every switch reset on reload and a guest who turned
 * off marketing email kept receiving it — the one category where ignoring the
 * request is not merely annoying but a compliance problem.
 *
 * public.notification_preferences has existed since 0008 and
 * app.enqueue_notification already consults it on every send. The table and
 * the reader were both there; only the writer was missing.
 */

const CHANNELS = ["in_app", "email", "push", "sms"] as const;

const Input = z.object({
  prefs: z
    .array(
      z.object({
        eventKey: z.string().min(1).max(100),
        channel: z.enum(CHANNELS),
        enabled: z.boolean(),
      }),
    )
    .min(1)
    .max(500),
});

export type SavePrefsResult = { ok: true; saved: number } | { ok: false; error: string };

export async function saveNotificationPrefsAction(
  input: z.input<typeof Input>,
): Promise<SavePrefsResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to change your notifications." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Those preferences could not be saved." };
  }

  const supabase = await createClient();

  /**
   * user_id is set from the SESSION, never from the request.
   *
   * RLS on notification_preferences already restricts rows to
   * user_id = auth.uid() in both directions, so a forged id would be refused
   * — but not sending one at all means there is nothing to forge.
   */
  const rows = parsed.data.prefs.map((p) => ({
    user_id: session.userId,
    event_key: p.eventKey,
    channel: p.channel,
    enabled: p.enabled,
  }));

  const { error } = await supabase
    .from("notification_preferences")
    .upsert(rows, { onConflict: "user_id,event_key,channel" });

  if (error) {
    console.error("saveNotificationPrefsAction:", describeDbError(error));
    return { ok: false, error: "We couldn't save those just now." };
  }

  revalidatePath("/account/notifications");
  return { ok: true, saved: rows.length };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * Notification preferences.
 *
 * The settings screen called a setTimeout and reported "Notification
 * preferences saved". `notification_preferences` existed and had never held a
 * single row — so every toggle reverted on refresh, and anyone who turned off
 * marketing email kept receiving it.
 *
 * Stored one row per (user, event, channel) rather than a jsonb blob on the
 * profile: the dispatcher asks "may I email this person about a price drop?",
 * which is a lookup, not a document to parse. It also means a new channel is
 * a new row rather than a migration over everybody's JSON.
 */

const Channel = z.enum(["email", "push", "sms"]);

const Input = z.object({
  preferences: z
    .array(
      z.object({
        eventKey: z.string().min(1).max(64),
        channel: Channel,
        enabled: z.boolean(),
      }),
    )
    .max(200),
});

export type SavePreferencesResult = { ok: true } | { ok: false; error: string };

/**
 * Topics nobody may switch off.
 *
 * A booking confirmation, a cancellation, a refund — these concern money the
 * guest has paid and a room they are turning up to. Letting them be disabled
 * means somebody misses a cancellation and travels anyway, and the screen
 * already tells them so ("Required — these concern money you have paid").
 * Enforced here because a checkbox that is merely `disabled` in the markup is
 * not enforced at all.
 */
const REQUIRED_EVENTS = new Set([
  "booking_confirmed",
  "booking_cancelled",
  "booking_updates",
  "payment_succeeded",
  "refund_issued",
]);

export async function saveNotificationPreferencesAction(
  input: z.infer<typeof Input>,
): Promise<SavePreferencesResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to change your preferences." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Those preferences could not be saved." };
  }

  const limit = await rateLimit("listing:save", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many changes just now. Give it a moment." };
  }

  const rows = parsed.data.preferences.map((pref) => ({
    user_id: session.userId,
    event_key: pref.eventKey,
    channel: pref.channel,
    // A required topic is forced back on regardless of what arrived.
    enabled: REQUIRED_EVENTS.has(pref.eventKey) ? true : pref.enabled,
  }));

  const supabase = await createClient();

  /**
   * Upsert on the natural key.
   *
   * Delete-then-insert would leave a window in which the dispatcher reads no
   * preferences at all and falls back to its defaults — which, for somebody
   * who has just switched marketing off, means sending exactly the email they
   * just declined.
   */
  const { error } = await supabase
    .from("notification_preferences")
    .upsert(rows, { onConflict: "user_id,event_key,channel" });

  if (error) {
    console.error("saveNotificationPreferencesAction:", error.message);
    return { ok: false, error: "We couldn't save those preferences. Try again." };
  }

  revalidatePath("/account/notifications");
  return { ok: true };
}

/** What this person has chosen, as the settings screen needs it. */
export async function getMyNotificationPreferencesAction(): Promise<
  { eventKey: string; channel: string; enabled: boolean }[]
> {
  const session = await getSession();
  if (!session) return [];

  const supabase = await createClient();
  const { data } = await supabase
    .from("notification_preferences")
    .select("event_key, channel, enabled");

  return (data ?? []).map((row) => ({
    eventKey: row.event_key as string,
    channel: row.channel as string,
    enabled: Boolean(row.enabled),
  }));
}

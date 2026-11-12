"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";

/**
 * Region and language, stored.
 *
 * The preferences screen awaited setTimeout(400) and announced "Preferences
 * saved", above a comment claiming "the write lands on profiles +
 * notification_preferences". It did not. Currency and language reset on every
 * reload, which on this site is not cosmetic: currency decides what a guest
 * is quoted.
 *
 * profiles.preferred_currency and preferred_locale have existed since the
 * first migration, and 0047 left both in the user-writable column grant —
 * deliberately, since they are a person's own settings and nothing financial
 * depends on them being immutable.
 */

const Input = z.object({
  currency: z.string().length(3).optional(),
  locale: z.string().min(2).max(10).optional(),
  timezone: z.string().max(64).optional(),
});

export type PreferencesResult = { ok: true } | { ok: false; error: string };

export async function savePreferencesAction(
  input: z.input<typeof Input>,
): Promise<PreferencesResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to change your preferences." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check those settings." };
  }

  /**
   * Built as a typed literal rather than a Record<string, string>.
   *
   * The generated row type rejects an index signature outright — which is the
   * type system doing its job: an open-ended object of column names is how a
   * column that should never be user-writable ends up in an update.
   */
  const patch: {
    preferred_currency?: string;
    preferred_locale?: string;
    timezone?: string;
  } = {};

  if (parsed.data.currency) patch.preferred_currency = parsed.data.currency;
  if (parsed.data.locale) patch.preferred_locale = parsed.data.locale;
  if (parsed.data.timezone) patch.timezone = parsed.data.timezone;

  if (Object.keys(patch).length === 0) return { ok: true };

  const supabase = await createClient();

  /**
   * No id in the filter beyond the caller's own.
   *
   * RLS restricts profiles updates to the owner anyway; passing the session's
   * id rather than one from the request means there is nothing to tamper
   * with in the first place.
   */
  const { error } = await supabase.from("profiles").update(patch).eq("id", session.userId);

  if (error) {
    console.error("savePreferencesAction:", describeDbError(error));
    return { ok: false, error: "We couldn't save those just now." };
  }

  revalidatePath("/account/preferences");
  revalidatePath("/account");
  return { ok: true };
}

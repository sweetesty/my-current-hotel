"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { COUNTRIES } from "@/lib/countries";
import { CURRENCIES } from "@/lib/format";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";

/**
 * Saving your own profile.
 *
 * The form called a setTimeout and reported "Profile updated". Nothing was
 * ever written, which is why the fields came back empty on every reload and
 * why Country rendered as a bare globe icon with no country beside it.
 */

const COUNTRY_CODES = COUNTRIES.map((c) => c.code) as [string, ...string[]];
const CURRENCY_CODES = Object.keys(CURRENCIES) as [string, ...string[]];

const Input = z.object({
  displayName: z.string().trim().min(1, "Enter a display name").max(80),
  givenName: z.string().trim().min(1, "Enter your first name").max(60),
  familyName: z.string().trim().min(1, "Enter your last name").max(60),
  phone: z
    .string()
    .trim()
    .max(32)
    .optional()
    .transform((v) => v || undefined),
  bio: z.string().trim().max(600).optional(),
  city: z.string().trim().max(120).optional(),
  /** Empty string means "not set" and is stored as null, not as "". */
  countryCode: z.enum(COUNTRY_CODES).or(z.literal("")).optional(),
  preferredCurrency: z.enum(CURRENCY_CODES).optional(),
  preferredLocale: z.string().trim().max(10).optional(),
});

export type SaveProfileResult = { ok: true } | { ok: false; error: string };

export async function saveMyProfileAction(
  input: z.input<typeof Input>,
): Promise<SaveProfileResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to update your profile." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check those details." };
  }

  const limit = await rateLimit("listing:save", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many changes just now. Give it a moment." };
  }

  const v = parsed.data;
  const supabase = await createClient();

  /**
   * Only the fields this form owns.
   *
   * Notably absent: `identity_status`, `account_status`, `is_superhost` and
   * anything role-shaped. A profile update must never be a route to granting
   * yourself a status the platform is supposed to award — the same reasoning
   * as `update_listing` refusing to read `status` from its payload.
   *
   * The id is pinned to the session rather than taken from the input, and RLS
   * would reject another id anyway. Both, because either one alone is a
   * single edit away from being the only thing standing between a user and
   * somebody else's row.
   */
  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: v.displayName,
      given_name: v.givenName,
      family_name: v.familyName,
      phone_e164: v.phone ?? null,
      bio: v.bio || null,
      city: v.city || null,
      country_code: v.countryCode || null,
      preferred_currency: v.preferredCurrency,
      preferred_locale: v.preferredLocale,
    })
    .eq("id", session.userId);

  if (error) {
    console.error("saveMyProfileAction:", error.message);
    return { ok: false, error: "We couldn't save your profile. Try again." };
  }

  revalidatePath("/account");
  return { ok: true };
}

/**
 * The host profile tab: display name and bio only.
 *
 * It saved with setTimeout(600) and announced "Host profile updated". The
 * full saveMyProfileAction cannot be reused here — it requires a legal first
 * and last name this form does not collect, so calling it would either fail
 * validation or make the component invent them.
 *
 * The "languages you speak" field is NOT saved, because there is no column
 * for it: profiles has display_name and bio and nothing about languages.
 * Writing it somewhere approximate would be worse than leaving it, and the
 * form now says so rather than implying otherwise.
 */
const HostProfileInput = z.object({
  displayName: z.string().trim().min(1, "Enter a display name").max(80),
  bio: z.string().trim().max(600).optional(),
});

export async function saveHostProfileAction(
  input: z.input<typeof HostProfileInput>,
): Promise<SaveProfileResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to update your profile." };

  const parsed = HostProfileInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check those details." };
  }

  const supabase = await createClient();

  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: parsed.data.displayName,
      bio: parsed.data.bio ?? null,
    })
    .eq("id", session.userId);

  if (error) {
    console.error("saveHostProfileAction:", describeDbError(error));
    return { ok: false, error: "We could not save that just now." };
  }

  revalidatePath("/host/settings");
  revalidatePath("/host");
  return { ok: true };
}

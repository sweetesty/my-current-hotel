import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { avatarUrl } from "@/lib/storage";
import type { User } from "@/lib/data/types";
import type { CurrencyCode } from "@/lib/format";

/**
 * Profile reads.
 *
 * Two distinct shapes, and the difference is the point:
 *
 *   getPublicProfile  — reads the `public_profiles` VIEW, which exposes only
 *                       what any visitor may see. Email, phone and date of
 *                       birth are not columns on it, so they cannot leak
 *                       through a careless select.
 *   getMyProfile      — reads the `profiles` table, which RLS scopes to the
 *                       caller's own row.
 *
 * A single function returning "the profile" would eventually be used in the
 * wrong place. Separate entry points make the wrong one hard to reach.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The public shape, padded to the `User` the components expect.
 *
 * Fields the view deliberately withholds come back as empty rather than
 * undefined — a component rendering `{user.email}` should show nothing, not
 * the string "undefined".
 */
/**
 * A display name split into given and family parts.
 *
 * First word is the given name, the rest is the family name — which is wrong
 * for plenty of naming conventions, and is why these are only a FALLBACK for
 * when the real columns are empty. Anyone can correct both on their profile,
 * and what they type there wins.
 */
function splitName(displayName: string | null | undefined): { given: string; family: string } {
  const parts = (displayName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { given: "", family: "" };
  return { given: parts[0]!, family: parts.slice(1).join(" ") };
}

function toPublicUser(row: any): User {
  return {
    id: row.id,
    displayName: row.display_name ?? "",
    // Derived, not selected. See the note on this function: the display name
    // is already public, so its first word discloses nothing new — and the
    // alternative was a blank "hosted by".
    givenName: (row.display_name ?? "").trim().split(/\s+/)[0] ?? "",
    familyName: "",
    email: "",
    // A PATH is stored, not a URL — see lib/storage.ts.
    avatarUrl: avatarUrl(row.avatar_path),
    bio: row.bio ?? undefined,
    roles: ["guest"],
    accountStatus: "active",
    identityStatus: row.identity_status ?? "unverified",
    countryCode: row.country_code ?? "",
    city: row.city ?? undefined,
    preferredCurrency: "NGN" as CurrencyCode,
    preferredLocale: "en",
    memberSince: row.member_since ?? "",
    isSuperhost: row.is_superhost ?? false,
    responseRatePct: row.response_rate_pct ?? undefined,
    /**
     * The listing page has rendered a "Speaks" row for host.languages all
     * along, and nothing ever populated it — so the block was dead and the
     * question was never asked. Both halves exist now.
     */
    languages: (row.languages as string[] | null)?.length ? (row.languages as string[]) : undefined,
    responseTimeMins: row.response_time_mins ?? undefined,
  } as User;
}

/** A host or another guest, as the public may see them. */
export const getPublicProfile = cache(async (userId: string): Promise<User | null> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("public_profiles")
    .select("id, display_name, avatar_path, bio, is_superhost, member_since, country_code, city, response_rate_pct, response_time_mins, identity_status, languages")
    .eq("id", userId)
    .maybeSingle();

  if (error && error.code !== "PGRST116") {
    throw new Error(`getPublicProfile(${userId}): ${error.message}`);
  }
  return data ? toPublicUser(data) : null;
});

/** Several public profiles at once, keyed by id — avoids a query per row. */
export const getPublicProfiles = cache(async (userIds: string[]): Promise<Record<string, User>> => {
  if (userIds.length === 0) return {};

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("public_profiles")
    .select("id, display_name, avatar_path, bio, is_superhost, member_since, country_code, city, response_rate_pct, response_time_mins, identity_status, languages")
    .in("id", [...new Set(userIds)]);

  if (error) throw new Error(`getPublicProfiles: ${error.message}`);

  return Object.fromEntries((data ?? []).map((row) => [row.id, toPublicUser(row)]));
});

/** The caller's own profile, with the private fields. */
/**
 * The signed-in user, for a page that cannot render without one.
 *
 * Exists to replace `currentHost` / `currentGuest` / `currentAdmin` from the
 * fixture layer, which every dashboard route imported — 22 host routes alone.
 * Those constants are a single hardcoded person, so every host saw the same
 * fictional name and every query scoped to "them" returned the same seeded
 * rows regardless of who had signed in.
 *
 * Throwing rather than returning null keeps the 22 call sites one line each.
 * It cannot fire in practice: the (dashboard) layouts call requireHost() /
 * requireAdmin() first and redirect anyone without a session. If it ever does
 * fire, a loud error is right — a dashboard rendering with no user is a bug,
 * not a state to degrade into.
 */
export const requireMyProfile = cache(async (): Promise<User> => {
  const profile = await getMyProfile();
  if (!profile) {
    throw new Error(
      "requireMyProfile: no signed-in profile. A route group layout should have redirected first.",
    );
  }
  return profile;
});

export const getMyProfile = cache(async (): Promise<User | null> => {
  const supabase = await createClient();

  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub as string | undefined;
  if (!userId) return null;

  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (error && error.code !== "PGRST116") {
    throw new Error(`getMyProfile: ${error.message}`);
  }
  if (!data) return null;

  /**
   * The claim first, the TABLE second — the third place this was wrong.
   *
   * `claims.app_roles` is minted by a Supabase access-token hook that was
   * never configured, so this array was empty for everyone, always. 0074
   * fixed it in the database (app.roles) and the session helper fixed it for
   * authorization, but this one feeds the UI — and an empty roles array here
   * means every control gated on `isAdmin` renders DISABLED.
   *
   * It is why the admin-roles switches looked present and did nothing: not a
   * broken handler, a viewer the page believed had no roles.
   *
   * Same guarantee as the other two: the lookup is keyed on the sub of a
   * signature-verified token, so a caller still cannot choose their own.
   */
  let roles = (claims?.claims?.app_roles ?? []) as string[];

  if (roles.length === 0) {
    const { data: roleRows } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .is("revoked_at", null);

    roles = (roleRows ?? []).map((row) => row.role as string);
  }

  return {
    ...toPublicUser(data),
    /**
     * Fall back to splitting the display name.
     *
     * These columns are null on a Google signup whose token carried only
     * `name` / `full_name`, and this spread sits on top of toPublicUser —
     * which already derives a given name — so `?? ""` actively OVERWROTE a
     * usable value with an empty one. Checkout then asked a signed-in person
     * to type in a name the platform already knew, under a heading saying
     * these details go to the host.
     *
     * Derived rather than backfilled alone, because the next OAuth provider
     * that omits them should not reintroduce the same blank form.
     */
    givenName: data.given_name || splitName(data.display_name).given,
    familyName: data.family_name || splitName(data.display_name).family,
    email: (claims?.claims?.email as string) ?? "",
    /**
     * These two were never mapped, so every badge that reads them saw
     * `undefined` and rendered "Pending" permanently.
     *
     * 0042 made the database side honest — it mirrors
     * auth.users.email_confirmed_at onto the profile — but that fix was
     * invisible while this function dropped the column on the way out. Worth
     * remembering: a column being correct in Postgres and a screen being
     * correct are two separate claims, and only the second one is what
     * somebody actually sees.
     */
    emailVerifiedAt: data.email_verified_at ?? undefined,
    phoneVerifiedAt: data.phone_verified_at ?? undefined,
    phone: data.phone_e164 ?? undefined,
    roles: roles.length ? roles : ["guest"],
    accountStatus: data.account_status ?? "active",
    preferredCurrency: (data.preferred_currency ?? "NGN") as CurrencyCode,
    preferredLocale: data.preferred_locale ?? "en",
    timezone: data.timezone ?? undefined,
  } as User;
});

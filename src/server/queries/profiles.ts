import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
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
    avatarUrl: row.avatar_path ?? "",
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
    responseTimeMins: row.response_time_mins ?? undefined,
  } as User;
}

/** A host or another guest, as the public may see them. */
export const getPublicProfile = cache(async (userId: string): Promise<User | null> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("public_profiles")
    .select("id, display_name, avatar_path, bio, is_superhost, member_since, country_code, city, response_rate_pct, response_time_mins, identity_status")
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
    .select("id, display_name, avatar_path, bio, is_superhost, member_since, country_code, city, response_rate_pct, response_time_mins, identity_status")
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

  const roles = (claims?.claims?.app_roles ?? []) as string[];

  return {
    ...toPublicUser(data),
    givenName: data.given_name ?? "",
    familyName: data.family_name ?? "",
    email: (claims?.claims?.email as string) ?? "",
    phone: data.phone_e164 ?? undefined,
    roles: roles.length ? roles : ["guest"],
    accountStatus: data.account_status ?? "active",
    preferredCurrency: (data.preferred_currency ?? "NGN") as CurrencyCode,
    preferredLocale: data.preferred_locale ?? "en",
    timezone: data.timezone ?? undefined,
  } as User;
});

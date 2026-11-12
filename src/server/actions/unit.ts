"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * Adding a room type.
 *
 * The form built a payload, threw it away with `void payload`, waited 600ms
 * and said "Room type added" — so a host with a six-room guesthouse could
 * list exactly one room type and never understand why the rest never appeared.
 */

const UnitInput = z.object({
  name: z.string().trim().min(2).max(120),
  unitType: z.enum(["entire_place", "private_room", "shared_bed"]),
  maxAdults: z.number().int().min(1).max(50),
  maxChildren: z.number().int().min(0).max(50),
  bedrooms: z.number().int().min(0).max(50),
  beds: z.number().int().min(1).max(100),
  bathrooms: z.number().min(0.5).max(50),
  // Capped well above any real property but far below a number that would
  // generate a damaging quantity of rows.
  instanceCount: z.number().int().min(1).max(200),
  // Minor units. The form collects major units and converts; this is the
  // boundary where that conversion must already have happened.
  baseNightly: z.number().int().min(1).max(1_000_000_00),
  cleaningFee: z.number().int().min(0).max(1_000_000_00),
  sizeSqm: z.number().min(0).max(100_000).optional(),
});

export type AddUnitResult = { ok: true; unitId: string } | { ok: false; error: string };

export async function addUnitAction(
  propertyId: string,
  input: z.infer<typeof UnitInput>,
): Promise<AddUnitResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to add a room." };
  if (!z.uuid().safeParse(propertyId).success) {
    return { ok: false, error: "That listing could not be found." };
  }

  const parsed = UnitInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `${issue?.path.join(".")}: ${issue?.message}` };
  }

  const limit = await rateLimit("listing:save", session.userId);
  if (!limit.success) return { ok: false, error: "Too many changes just now. Give it a moment." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_unit", {
    p_property_id: propertyId,
    p_unit: parsed.data,
  });

  if (error) {
    console.error("addUnitAction:", error.message);
    if (/duplicate key|units_property_id_name/i.test(error.message)) {
      return { ok: false, error: "You already have a room type with that name." };
    }
    if (/42501|insufficient_privilege/i.test(error.message)) {
      return { ok: false, error: "You don't have permission to change this listing." };
    }
    return { ok: false, error: "We couldn't add that room type. Try again." };
  }

  revalidatePath(`/host/listings/${propertyId}`);
  return { ok: true, unitId: (data as { id: string }).id };
}

/**
 * Editing an existing room type.
 *
 * "Edit this room type" in the listing editor pointed at a route that did not
 * exist, so a wrong bed count or a wrong nightly rate was permanent once the
 * unit had been added.
 */
export async function updateUnitAction(
  unitId: string,
  input: Partial<z.infer<typeof UnitInput>>,
): Promise<AddUnitResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to edit this room." };
  if (!z.uuid().safeParse(unitId).success) return { ok: false, error: "Unknown room type." };

  const parsed = UnitInput.partial().safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `${issue?.path.join(".")}: ${issue?.message}` };
  }

  const limit = await rateLimit("listing:save", session.userId);
  if (!limit.success) return { ok: false, error: "Too many changes just now. Give it a moment." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("update_unit", {
    p_unit_id: unitId,
    p_patch: parsed.data,
  });

  if (error) {
    console.error("updateUnitAction:", error.message);
    if (/duplicate key|units_property_id_name/i.test(error.message)) {
      return { ok: false, error: "You already have a room type with that name." };
    }
    if (/42501|insufficient_privilege/i.test(error.message)) {
      return { ok: false, error: "You don't have permission to change this listing." };
    }
    if (/unit_not_found/i.test(error.message)) {
      return { ok: false, error: "That room type no longer exists." };
    }
    return { ok: false, error: "We couldn't save those changes. Try again." };
  }

  return { ok: true, unitId: (data as { id: string }).id };
}

/**
 * How many of a room type's rooms are currently booked.
 *
 * Shown before the host tries to reduce the count, because rooms with live
 * bookings cannot be removed — finding that out afterwards, from a number
 * that silently refused to go down, is worse than being told first.
 */
export async function unitRoomUsageAction(
  unitId: string,
): Promise<{ total: number; booked: number } | null> {
  const session = await getSession();
  if (!session) return null;
  if (!z.uuid().safeParse(unitId).success) return null;

  const supabase = await createClient();
  const { data } = await supabase.rpc("unit_room_usage", { p_unit_id: unitId });
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;

  return { total: Number(row.total ?? 0), booked: Number(row.booked ?? 0) };
}

/* ------------------------------------------------------------------------- */

/**
 * Saving an unfinished onboarding wizard.
 *
 * "Draft saved" was a setTimeout with no storage anywhere in the schema, so a
 * host who left after ten of eleven steps lost all of it.
 *
 * The payload is stored as-is rather than validated field by field: it is a
 * half-finished form by definition, and rejecting it for being incomplete
 * would defeat the purpose. It is re-validated in full by `submitListingAction`
 * before anything becomes a listing.
 */
export type SaveDraftResult = { ok: true } | { ok: false; error: string };

export async function saveListingDraftAction(
  draft: unknown,
  currentStep?: string,
): Promise<SaveDraftResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to save your progress." };

  // A bound on size rather than on shape — a draft is free-form, but it is
  // not a place to store arbitrary quantities of data.
  const serialised = JSON.stringify(draft ?? {});
  if (serialised.length > 200_000) {
    return { ok: false, error: "This draft is too large to save." };
  }

  const limit = await rateLimit("listing:save", session.userId);
  if (!limit.success) return { ok: false, error: "Saving too often. Give it a moment." };

  const supabase = await createClient();
  const { error } = await supabase.from("listing_drafts").upsert(
    {
      host_id: session.userId,
      draft: JSON.parse(serialised),
      current_step: currentStep ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "host_id" },
  );

  if (error) {
    console.error("saveListingDraftAction:", error.message);
    return { ok: false, error: "We couldn't save your progress. Try again." };
  }

  return { ok: true };
}

/**
 * The saved draft, if there is one.
 *
 * The wizard autosaves to localStorage, which covers a refresh or a crash on
 * the same machine. This is what makes "pick up exactly where you left off"
 * true on a different device — which is the case a host actually hits, having
 * started on a laptop and come back on a phone.
 *
 * RLS restricts the table to the owner's own row, so there is nothing to scope
 * here beyond being signed in.
 */
/**
 * What the wizard already knows about this host as a PERSON.
 *
 * Three of the twelve steps — legal name, identity documents and payout
 * details — describe the host, not the property. A verified host adding a
 * second flat was being walked through all three again, re-entering an ID
 * number the platform had already checked, which is both insulting and a
 * reason to abandon halfway.
 *
 * Returned so /host/listings/new can skip past them and the wizard can
 * prefill them, rather than each screen fetching its own.
 */
export type HostProfileFacts = {
  legalFirstName?: string;
  legalLastName?: string;
  displayName?: string;
  phone?: string;
  countryCode?: string;
  identityVerified: boolean;
  hasPayoutAccount: boolean;
};

export async function hostProfileFactsAction(): Promise<HostProfileFacts | null> {
  const session = await getSession();
  if (!session) return null;

  const supabase = await createClient();

  const [{ data: profile }, { count: payoutAccounts }] = await Promise.all([
    supabase
      .from("profiles")
      .select("given_name, family_name, display_name, phone_e164, country_code, identity_status")
      .eq("id", session.userId)
      .maybeSingle(),
    supabase
      .from("payout_accounts")
      .select("id", { count: "exact", head: true })
      .eq("host_id", session.userId),
  ]);

  return {
    legalFirstName: profile?.given_name ?? undefined,
    legalLastName: profile?.family_name ?? undefined,
    displayName: profile?.display_name ?? undefined,
    // Already on the profile. Asking for it again reads as having lost it.
    phone: profile?.phone_e164 ?? undefined,
    countryCode: profile?.country_code ?? undefined,
    identityVerified: profile?.identity_status === "verified",
    hasPayoutAccount: (payoutAccounts ?? 0) > 0,
  };
}

export async function loadListingDraftAction(): Promise<unknown | null> {
  const session = await getSession();
  if (!session) return null;

  const supabase = await createClient();
  const { data } = await supabase
    .from("listing_drafts")
    .select("draft")
    .eq("host_id", session.userId)
    .maybeSingle();

  return data?.draft ?? null;
}

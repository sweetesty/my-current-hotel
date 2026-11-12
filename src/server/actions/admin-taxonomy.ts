"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";

/**
 * Editing the amenity and property-type lists.
 *
 * "Add amenity", "Add type" and the per-row "Edit" buttons had no handlers,
 * so the taxonomy every listing is described with could only be changed by a
 * migration.
 */

const AmenityInput = z.object({
  key: z
    .string()
    .trim()
    .min(2)
    .max(40)
    // Keys end up in URLs, filter params and seed data. Anything outside this
    // set would need escaping in several places that do not escape it.
    .regex(/^[a-z0-9_]+$/, "Use lowercase letters, numbers and underscores"),
  name: z.string().trim().min(1).max(80),
  groupKey: z.string().trim().min(1).max(40),
  icon: z.string().trim().max(40).optional(),
  isFilterable: z.boolean().default(true),
  isHighlight: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

const TypeInput = z.object({
  key: z.string().trim().min(2).max(40).regex(/^[a-z0-9_]+$/, "Use lowercase letters, numbers and underscores"),
  name: z.string().trim().min(1).max(80),
  category: z.string().trim().min(1).max(40),
  description: z.string().trim().max(300).optional(),
  icon: z.string().trim().max(40).optional(),
  isActive: z.boolean().default(true),
});

export type TaxonomyResult = { ok: true } | { ok: false; error: string };

function translate(message: string): string {
  if (message.includes("insufficient_privilege")) return "This is an admin action.";
  return message;
}

export async function saveAmenityAction(
  input: z.input<typeof AmenityInput>,
): Promise<TaxonomyResult> {
  const parsed = AmenityInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check those details." };
  }

  const supabase = await createClient();
  const v = parsed.data;

  const { error } = await supabase.rpc("upsert_amenity", {
    p_key: v.key,
    p_name: v.name,
    p_group_key: v.groupKey,
    p_icon: v.icon || undefined,
    p_is_filterable: v.isFilterable,
    p_is_highlight: v.isHighlight,
    p_is_active: v.isActive,
  });

  if (error) {
    console.error("saveAmenityAction:", describeDbError(error));
    return { ok: false, error: translate(error.message) };
  }

  revalidatePath("/admin/config/amenities");
  return { ok: true };
}

export async function savePropertyTypeAction(
  input: z.input<typeof TypeInput>,
): Promise<TaxonomyResult> {
  const parsed = TypeInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check those details." };
  }

  const supabase = await createClient();
  const v = parsed.data;

  const { error } = await supabase.rpc("upsert_property_type", {
    p_key: v.key,
    p_name: v.name,
    p_category: v.category,
    p_description: v.description || undefined,
    p_icon: v.icon || undefined,
    p_is_active: v.isActive,
  });

  if (error) {
    console.error("savePropertyTypeAction:", describeDbError(error));
    return { ok: false, error: translate(error.message) };
  }

  revalidatePath("/admin/config/property-types");
  return { ok: true };
}

export async function setTaxonomyActiveAction(
  kind: "amenity" | "property_type",
  key: string,
  active: boolean,
): Promise<TaxonomyResult> {
  const supabase = await createClient();

  const { error } = await supabase.rpc("set_taxonomy_active", {
    p_kind: kind,
    p_key: key,
    p_active: active,
  });

  if (error) {
    console.error("setTaxonomyActiveAction:", describeDbError(error));
    return { ok: false, error: translate(error.message) };
  }

  revalidatePath(`/admin/config/${kind === "amenity" ? "amenities" : "property-types"}`);
  return { ok: true };
}

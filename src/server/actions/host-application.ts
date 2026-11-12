"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";
import { dispatchNotificationsNow } from "@/server/notifications/dispatch-now";

/**
 * Applying to host, and deciding those applications.
 *
 * 0092 moved hosting from self-service to an admin decision. These are the
 * two calls that make it usable — without them the role can only be granted
 * by running SQL, which is where this started.
 */

const ApplyInput = z.object({
  about: z.string().trim().max(1000).optional(),
  propertySummary: z.string().trim().max(500).optional(),
});

export type ApplyResult = { ok: true } | { ok: false; error: string };

export async function applyToHostAction(input: z.input<typeof ApplyInput>): Promise<ApplyResult> {
  const parsed = ApplyInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check those details and try again." };

  const supabase = await createClient();

  const { error } = await supabase.rpc("apply_to_host", {
    p_about: parsed.data.about || undefined,
    p_property_summary: parsed.data.propertySummary || undefined,
  });

  if (error) {
    console.error("applyToHostAction:", describeDbError(error));

    if (error.message.includes("already a host")) {
      return { ok: false, error: "You can already host — open your host dashboard." };
    }
    return { ok: false, error: "We couldn't send your application just now." };
  }

  revalidatePath("/host/apply");
  return { ok: true };
}

const DecideInput = z.object({
  applicationId: z.uuid(),
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
});

export async function decideHostApplicationAction(
  input: z.input<typeof DecideInput>,
): Promise<ApplyResult> {
  const parsed = DecideInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That decision is not valid." };

  const supabase = await createClient();

  const { error } = await supabase.rpc("decide_host_application", {
    p_application_id: parsed.data.applicationId,
    p_approve: parsed.data.approve,
    p_note: parsed.data.note || undefined,
  });

  if (error) {
    console.error("decideHostApplicationAction:", describeDbError(error));

    if (error.message.includes("needs a reason")) {
      return { ok: false, error: "Say why — the applicant is told, and can apply again." };
    }
    if (error.message.includes("already")) {
      return { ok: false, error: "This application has already been decided." };
    }
    if (error.message.includes("insufficient_privilege")) {
      return { ok: false, error: "This is an admin action." };
    }
    return { ok: false, error: describeDbError(error) };
  }

  await dispatchNotificationsNow();

  revalidatePath("/admin/hosts");
  return { ok: true };
}

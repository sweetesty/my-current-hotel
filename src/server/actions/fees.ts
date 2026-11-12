"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";

/**
 * Changing what the platform charges.
 *
 * The admin fee screen saved with setTimeout(700). set_fee_rules (0078) closes
 * the rule currently in force and inserts a new one, so past bookings keep
 * resolving the rate they were actually priced with — editing in place would
 * retroactively rewrite what we charged people according to our own records.
 */

const Input = z.object({
  commissionBps: z.number().int().min(0).max(9999),
  serviceFeeBps: z.number().int().min(0).max(9999),
});

export type FeeResult = { ok: true } | { ok: false; error: string };

export async function setFeeRulesAction(input: z.input<typeof Input>): Promise<FeeResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Rates must be between 0 and 9999 basis points.",
    };
  }

  const supabase = await createClient();

  const { error } = await supabase.rpc("set_fee_rules", {
    p_commission_bps: parsed.data.commissionBps,
    p_service_fee_bps: parsed.data.serviceFeeBps,
  });

  if (error) {
    console.error("setFeeRulesAction:", describeDbError(error));

    if (error.message.includes("insufficient_privilege")) {
      return { ok: false, error: "Only an admin can change fee rules." };
    }
    return { ok: false, error: describeDbError(error) };
  }

  revalidatePath("/admin/config");
  return { ok: true };
}

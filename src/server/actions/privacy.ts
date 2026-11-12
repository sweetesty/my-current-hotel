"use server";

import { revalidatePath } from "next/cache";

import { getSession } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";

/**
 * The two rights the privacy page exists to deliver.
 *
 * Both used to be setTimeout plus a confident toast — "we will email a
 * download link within 30 days", "your account closes in 30 days". Nothing
 * was requested, nothing was scheduled, and somebody who wanted out of the
 * platform was told it was already happening.
 */

export type ExportResult =
  | { ok: true; json: string; filename: string }
  | { ok: false; error: string };

/**
 * Returns the data itself, not a promise to email it later.
 *
 * The 30-day language came from the GDPR deadline, which is a maximum, not a
 * target. Everything about a user lives in one database and can be assembled
 * in a query — so it is, and the browser saves the file.
 */
export async function exportMyDataAction(): Promise<ExportResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to export your data." };

  const supabase = await createClient();

  const { data, error } = await supabase.rpc("export_my_data");

  if (error) {
    console.error("exportMyDataAction:", describeDbError(error));
    return { ok: false, error: "We couldn't assemble your data just now." };
  }

  const stamp = new Date().toISOString().slice(0, 10);

  return {
    ok: true,
    json: JSON.stringify(data, null, 2),
    filename: `my-current-hotel-data-${stamp}.json`,
  };
}

export type DeletionResult =
  | { ok: true; scheduledFor: string | null }
  | { ok: false; error: string };

export async function requestAccountDeletionAction(cancel = false): Promise<DeletionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to change your account." };

  const supabase = await createClient();

  const { data, error } = await supabase.rpc("request_account_deletion", { p_cancel: cancel });

  if (error) {
    console.error("requestAccountDeletionAction:", describeDbError(error));

    /**
     * The live-booking refusal is surfaced verbatim.
     *
     * "Something went wrong" would leave somebody trying the same button
     * forever; the real message tells them exactly what to do first.
     */
    if (error.message.includes("still live")) {
      return {
        ok: false,
        error:
          "You have bookings that haven't happened yet. Cancel them first — closing your account " +
          "would leave your hosts expecting a guest they can no longer reach.",
      };
    }

    return { ok: false, error: "We couldn't update your account just now." };
  }

  revalidatePath("/account/privacy");
  return { ok: true, scheduledFor: (data as string | null) ?? null };
}

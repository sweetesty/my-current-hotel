"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";
import { dispatchNotificationsNow } from "@/server/notifications/dispatch-now";

/**
 * Suspension and identity decisions.
 *
 * Four buttons across two screens each — Suspend, Reinstate, Approve, Reject
 * — all without handlers. An admin could read everything about a fraudulent
 * account and do nothing about it, and a host who had uploaded their ID could
 * not be approved by anybody.
 *
 * Both run as the CALLER. The functions check app.is_admin() themselves, and
 * that check means nothing if this layer escalates first.
 */

const StatusInput = z.object({
  userId: z.uuid(),
  status: z.enum(["active", "suspended"]),
  reason: z.string().trim().max(500).optional(),
});

const IdentityInput = z.object({
  userId: z.uuid(),
  status: z.enum(["unverified", "pending", "verified", "rejected", "expired"]),
  reason: z.string().trim().max(500).optional(),
});

export type AdminUserResult = { ok: true } | { ok: false; error: string };

export async function setAccountStatusAction(
  input: z.input<typeof StatusInput>,
): Promise<AdminUserResult> {
  const parsed = StatusInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That request is not valid." };

  const supabase = await createClient();

  const { error } = await supabase.rpc("set_account_status", {
    p_user: parsed.data.userId,
    p_status: parsed.data.status,
    p_reason: parsed.data.reason || undefined,
  });

  if (error) {
    console.error("setAccountStatusAction:", describeDbError(error));

    if (error.message.includes("your own account")) {
      return {
        ok: false,
        error: "You can't suspend your own account — you would lock yourself out of undoing it.",
      };
    }
    if (error.message.includes("insufficient_privilege")) {
      return { ok: false, error: "This is an admin action." };
    }
    return { ok: false, error: describeDbError(error) };
  }

  await dispatchNotificationsNow();

  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${parsed.data.userId}`);
  return { ok: true };
}

export async function setIdentityStatusAction(
  input: z.input<typeof IdentityInput>,
): Promise<AdminUserResult> {
  const parsed = IdentityInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That request is not valid." };

  const supabase = await createClient();

  const { error } = await supabase.rpc("set_identity_status", {
    p_user: parsed.data.userId,
    p_status: parsed.data.status,
    p_reason: parsed.data.reason || undefined,
  });

  if (error) {
    console.error("setIdentityStatusAction:", describeDbError(error));

    if (error.message.includes("your own identity")) {
      return { ok: false, error: "You can't verify your own identity." };
    }
    if (error.message.includes("insufficient_privilege")) {
      return { ok: false, error: "This is an admin action." };
    }
    return { ok: false, error: describeDbError(error) };
  }

  await dispatchNotificationsNow();

  revalidatePath("/admin/users");
  revalidatePath("/admin/users/verification");
  revalidatePath(`/admin/users/${parsed.data.userId}`);
  return { ok: true };
}

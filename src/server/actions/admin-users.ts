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

  /**
   * Verifying somebody also decides their host application.
   *
   * There were two queues for one decision — "host verification" and "host
   * applications" — and they could disagree: a verified person still waiting
   * to host, or hosting granted to somebody whose documents nobody had
   * opened. Two screens, one question, and an admin expected to remember
   * both.
   *
   * The documents ARE the application. The onboarding collects identity and
   * property together and sends them in one go, so the decision recorded
   * against the documents carries the application with it: verified grants
   * hosting, rejected refuses it.
   *
   * Deliberately not fatal. The identity decision is already recorded and
   * must not look like it failed because the application could not be
   * updated alongside it.
   */
  if (parsed.data.status === "verified" || parsed.data.status === "rejected") {
    const { data: application } = await supabase
      .from("host_applications")
      .select("id")
      .eq("user_id", parsed.data.userId)
      .eq("status", "pending")
      .maybeSingle();

    if (application) {
      const { error: decideError } = await supabase.rpc("decide_host_application", {
        p_application_id: application.id as string,
        p_approve: parsed.data.status === "verified",
        p_note: parsed.data.reason || undefined,
      });

      if (decideError) {
        console.error("setIdentityStatusAction / application:", describeDbError(decideError));
      }
    }
  }

  await dispatchNotificationsNow();

  revalidatePath("/admin/users");
  revalidatePath("/admin/users/verification");
  revalidatePath("/admin/hosts");
  revalidatePath(`/admin/users/${parsed.data.userId}`);
  return { ok: true };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";

/**
 * Granting and revoking roles from the admin portal.
 *
 * There was no way to appoint an admin at all: admin@demo holds the only
 * admin_super, granted by a seed script, and every other role would have had
 * to be inserted by hand. That is also why the demo account could not be
 * deleted — doing so would leave nobody able to moderate, decide a dispute or
 * suspend an account.
 *
 * set_user_role (0087) owns the rules; this is a thin caller, and runs as the
 * CALLER so the admin_super check means something.
 */

const Input = z.object({
  userId: z.uuid(),
  role: z.enum([
    "host",
    "admin_support",
    "admin_moderator",
    "admin_finance",
    "admin_super",
  ]),
  grant: z.boolean(),
});

export type RoleResult = { ok: true } | { ok: false; error: string };

export async function setUserRoleAction(input: z.input<typeof Input>): Promise<RoleResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That role change is not valid." };

  const supabase = await createClient();

  const { error } = await supabase.rpc("set_user_role", {
    p_user: parsed.data.userId,
    p_role: parsed.data.role,
    p_grant: parsed.data.grant,
  });

  if (error) {
    console.error("setUserRoleAction:", describeDbError(error));

    // Each of these is something the admin can act on, so each is said plainly.
    if (error.message.includes("only a super admin")) {
      return { ok: false, error: "Only a super admin can change roles." };
    }
    if (error.message.includes("your own roles")) {
      return { ok: false, error: "You can't change your own roles." };
    }
    if (error.message.includes("last super admin")) {
      return {
        ok: false,
        error: "This is the last super admin. Appoint another one before revoking this.",
      };
    }
    return { ok: false, error: describeDbError(error) };
  }

  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${parsed.data.userId}`);
  return { ok: true };
}

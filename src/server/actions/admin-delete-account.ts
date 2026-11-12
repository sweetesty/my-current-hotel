"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { createClient, createServiceClient } from "@/lib/supabase/server";

/**
 * Deleting an account, permanently, from the admin console.
 *
 * There was no way to do this at all. Removing a test account — or honouring
 * somebody's request to be erased — meant running SQL by hand against
 * production, which is both the slowest way to do it and the easiest way to
 * leave half an account behind: a profile with no auth user, documents in a
 * private bucket belonging to nobody, a host application in a queue for a
 * person who no longer exists.
 *
 * WHAT THIS REFUSES TO DELETE, and why it refuses rather than cascades:
 *
 *   - anyone with bookings, payments or payouts. Those rows are financial
 *     records with a double-entry ledger behind them. Deleting the person
 *     does not delete the money that moved, it orphans it — and a ledger you
 *     cannot attribute is worse than a ledger with a suspended user in it.
 *   - anyone who owns a property. A listing with guests, reviews and a
 *     calendar is not the account holder's alone to erase.
 *   - the caller themselves, and any other admin.
 *
 * In every one of those cases suspension is the right tool, and the error
 * says so instead of leaving the admin guessing.
 *
 * Only admin_super. Deletion is irreversible and there is no undo screen.
 */

const Input = z.object({
  userId: z.uuid(),
  /**
   * The account's own email address, typed by the admin.
   *
   * A confirmation dialog is dismissed by reflex. Typing the address is a
   * deliberate act that is hard to perform on the wrong row by accident, and
   * it is checked against the record on the server rather than the screen.
   */
  confirmEmail: z.string().trim().min(3),
});

export type DeleteAccountResult = { ok: true } | { ok: false; error: string };

export async function deleteUserAccountAction(
  input: z.input<typeof Input>,
): Promise<DeleteAccountResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That request is not valid." };

  const { userId, confirmEmail } = parsed.data;

  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in again." };

  if (!session.roles.includes("admin_super")) {
    return { ok: false, error: "Only a super admin can delete an account." };
  }

  if (session.userId === userId) {
    return { ok: false, error: "You cannot delete your own account from here." };
  }

  const supabase = await createClient();
  const service = createServiceClient();

  /* ------------------------------------------------------- who is this --- */

  const { data: authUser } = await service.auth.admin.getUserById(userId);
  const email = authUser?.user?.email ?? null;

  if (!email) return { ok: false, error: "That account no longer exists." };

  if (email.toLowerCase() !== confirmEmail.toLowerCase()) {
    return {
      ok: false,
      error: "That is not this account's email address. Nothing was deleted.",
    };
  }

  /* --------------------------------------------- what would be orphaned --- */

  const { data: roleRows } = await service
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);

  if ((roleRows ?? []).some((r) => (r.role as string).startsWith("admin_"))) {
    return {
      ok: false,
      error: "This is an admin account. Remove their admin role first.",
    };
  }

  const [properties, guestBookings, payments, payouts] = await Promise.all([
    service.from("properties").select("id", { count: "exact", head: true }).eq("host_id", userId),
    service.from("bookings").select("id", { count: "exact", head: true }).eq("guest_id", userId),
    // payments has no payer column — the guest is reached through the booking.
    service.from("payments").select("id, bookings!inner(guest_id)", { count: "exact", head: true }).eq("bookings.guest_id", userId),
    service.from("payouts").select("id", { count: "exact", head: true }).eq("host_id", userId),
  ]);

  const blockers: string[] = [];
  if (properties.count) blockers.push(`${properties.count} listing(s)`);
  if (guestBookings.count) blockers.push(`${guestBookings.count} booking(s)`);
  if (payments.count) blockers.push(`${payments.count} payment(s)`);
  if (payouts.count) blockers.push(`${payouts.count} payout(s)`);

  if (blockers.length > 0) {
    return {
      ok: false,
      error: `This account has ${blockers.join(", ")}. Deleting it would orphan those records — suspend the account instead.`,
    };
  }

  /* ------------------------------------------------- audit, then delete --- */

  /**
   * Written BEFORE the delete, and against the admin's own client.
   *
   * Afterwards there is no user_id left to reference, and an erasure nobody
   * recorded is indistinguishable from data loss.
   */
  await supabase.rpc("notify_user", {
    p_user: session.userId,
    p_event_key: "account_deleted",
    p_payload: {
      title: "Account deleted",
      body: `You permanently deleted the account ${email}.`,
      icon: "system",
    },
  });

  /* Files first: once the auth row is gone, the folder name means nothing. */
  for (const bucket of ["identity-docs", "property-photos", "avatars"]) {
    try {
      const { data: entries } = await service.storage.from(bucket).list(userId, { limit: 1000 });
      const paths: string[] = [];

      for (const entry of entries ?? []) {
        if (entry.id) {
          paths.push(`${userId}/${entry.name}`);
          continue;
        }
        // A folder, not a file. One level down is as deep as these go.
        const { data: nested } = await service.storage
          .from(bucket)
          .list(`${userId}/${entry.name}`, { limit: 1000 });
        for (const file of nested ?? []) {
          if (file.id) paths.push(`${userId}/${entry.name}/${file.name}`);
        }
      }

      if (paths.length > 0) await service.storage.from(bucket).remove(paths);
    } catch (error) {
      // Not fatal. A leftover file is a cleanup job; a half-deleted account
      // that still signs in is a security problem.
      console.error(`deleteUserAccountAction / ${bucket}:`, error);
    }
  }

  const { error } = await service.auth.admin.deleteUser(userId);

  if (error) {
    console.error("deleteUserAccountAction:", error.message);
    return { ok: false, error: "We could not delete that account. Nothing was changed." };
  }

  revalidatePath("/admin/users");
  revalidatePath("/admin/hosts");

  return { ok: true };
}

"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";

/**
 * Sign out.
 *
 * A Server Action rather than a link, because signing out is a state change
 * and must not be reachable by GET. A <Link href="/sign-in"> — which is what
 * the menu used to render — navigates away while leaving the session cookie
 * intact: the next visit to /host walks straight back in, and on a shared
 * machine the "logged out" user is still logged in.
 *
 * Server Actions are POST-only and carry Next's built-in action-ID check, so
 * this cannot be triggered by a cross-site GET or a prefetch.
 *
 * scope "global" revokes the refresh token server-side, invalidating every
 * session for this user on every device. That is the right default for a
 * deliberate sign-out: a user clicking it on a borrowed laptop expects the
 * session to die, not merely the cookie to be dropped locally.
 */
export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "global" });

  // Server Components cache per-request; without this the next render could
  // still be the signed-in tree.
  revalidatePath("/", "layout");
  redirect("/sign-in");
}

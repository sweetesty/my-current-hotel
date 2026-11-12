"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * Ending one session.
 *
 * The security card could list sessions but not act on them — the only
 * control was "Sign out everywhere", which also signs the person out. See
 * 0050 for why this goes through a function rather than the GoTrue API.
 */

const Input = z.object({ sessionId: z.string().uuid() });

export type RevokeSessionResult = { ok: true } | { ok: false; error: string };

export async function revokeSessionAction(
  input: z.infer<typeof Input>,
): Promise<RevokeSessionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to manage your devices." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That device could not be signed out." };

  /**
   * Rate limited like any other account change.
   *
   * The function is scoped to the caller's own sessions, so this is not
   * guarding against enumeration — it guards against a stuck client looping
   * on a failure and hammering the auth tables.
   */
  const limit = await rateLimit("listing:save", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many changes just now. Give it a moment." };
  }

  const supabase = await createClient();

  // No user id is passed: revoke_my_session scopes itself to auth.uid().
  const { data, error } = await supabase.rpc("revoke_my_session", {
    p_session_id: parsed.data.sessionId,
  });

  if (error) {
    console.error("revokeSessionAction:", error.message);
    return {
      ok: false,
      error:
        /cannot revoke the current session/i.test(error.message)
          ? "That's this device. Use Sign out everywhere to leave."
          : "We couldn't sign that device out. Try again.",
    };
  }

  /**
   * `false` means the row had already gone.
   *
   * Reported as success: the device is signed out, which is what was asked
   * for. Treating it as an error would show a failure for an outcome that was
   * achieved.
   */
  if (data === false) {
    revalidatePath("/account/security");
    return { ok: true };
  }

  revalidatePath("/account/security");
  return { ok: true };
}

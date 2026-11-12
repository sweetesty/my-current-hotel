"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * Pointing a profile at a freshly uploaded avatar.
 *
 * The bytes go browser → Storage directly, because a Server Action body is
 * capped at 1MB and a phone photograph is routinely larger. This writes the
 * resulting path onto the profile and removes whatever it replaced.
 */

const Input = z.object({
  /**
   * Must live under the caller's own folder.
   *
   * Checked below against the session rather than trusted. Storage policy
   * already restricts writes to `<uid>/…`, but this action writes a path into
   * a profile row, and nothing stops a caller passing a path they did not
   * upload — including another user's avatar, which would be a small but real
   * way to impersonate someone.
   */
  path: z.string().min(1).max(512),
});

export type SaveAvatarResult = { ok: true; url: string } | { ok: false; error: string };

export async function saveAvatarAction(
  input: z.infer<typeof Input>,
): Promise<SaveAvatarResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to change your photo." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That photo could not be saved." };

  const limit = await rateLimit("listing:save", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many changes just now. Give it a moment." };
  }

  const { path } = parsed.data;

  /**
   * The ownership check.
   *
   * Compared against the first path segment, and `..` is rejected outright so
   * a path cannot climb out of the folder it appears to be in.
   */
  if (path.includes("..") || path.split("/")[0] !== session.userId) {
    return { ok: false, error: "That photo could not be saved." };
  }

  const supabase = await createClient();

  // The previous file, so it can be removed once the profile no longer
  // points at it. Read before the update, for obvious reasons.
  const { data: before } = await supabase
    .from("profiles")
    .select("avatar_path")
    .eq("id", session.userId)
    .maybeSingle();

  const { error } = await supabase
    .from("profiles")
    .update({ avatar_path: path })
    .eq("id", session.userId);

  if (error) {
    console.error("saveAvatarAction:", error.message);
    return { ok: false, error: "We couldn't save your photo. Try again." };
  }

  /**
   * Tidy up the old file — best effort, after the profile is already correct.
   *
   * A failure here leaves an orphaned object in a bucket, which costs storage
   * and nothing else. Reporting it as an error would tell someone their photo
   * did not change when it demonstrably did.
   */
  const previous = before?.avatar_path as string | null | undefined;
  if (previous && previous !== path && previous.split("/")[0] === session.userId) {
    const { error: removeError } = await supabase.storage.from("avatars").remove([previous]);
    if (removeError) console.warn("saveAvatarAction: orphaned avatar", previous, removeError.message);
  }

  const { data: pub } = supabase.storage.from("avatars").getPublicUrl(path);

  revalidatePath("/account");
  return { ok: true, url: pub.publicUrl };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * Property photos.
 *
 * There was no upload anywhere in the codebase. The buckets have existed since
 * 0022 and nothing had ever written to them: the wizard and the editor
 * collected `photoCount: 8` — a number, not files — so the step could report
 * itself complete with no storage layer behind it. A listing with no photos is
 * unsellable, so this was the gap that stopped a host acquiring a guest.
 *
 * WHY THE BYTES DO NOT COME THROUGH HERE
 *
 * Server Actions carry a 1MB request body by default, and the bucket accepts
 * images up to 10MB. Routing files through an action would fail on most real
 * photographs, and raising the limit would mean every image transits our
 * server for no benefit.
 *
 * The browser uploads straight to Supabase Storage using its own session —
 * `property_photos_host_write` already restricts that to `<user-id>/…` and
 * requires the host role — and then calls `attachPhotosAction` to record the
 * rows. These functions own the DATABASE side: ownership, ordering, the
 * cover, and deletion.
 */

/**
 * The folder a given host must upload into.
 *
 * Returned rather than assembled in the browser so the rule lives in one
 * place: the storage policy checks `(storage.foldername(name))[1] = auth.uid()`,
 * and a client that builds its own path will get a 403 it cannot explain.
 */
export async function photoUploadPrefixAction(
  propertyId: string,
): Promise<{ ok: true; prefix: string } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to add photos." };
  if (!z.uuid().safeParse(propertyId).success) {
    return { ok: false, error: "That listing could not be found." };
  }

  const supabase = await createClient();

  /**
   * Confirm the caller can manage this listing BEFORE handing back a path.
   *
   * Storage would refuse a write outside their own folder anyway, but a
   * prefix handed out for someone else's property invites a client to upload
   * files that then attach to nothing — orphaned objects nobody is billed for
   * noticing.
   */
  const { data: property } = await supabase
    .from("properties")
    .select("id")
    .eq("id", propertyId)
    .maybeSingle();

  if (!property) return { ok: false, error: "That listing could not be found." };

  return { ok: true, prefix: `${session.userId}/${propertyId}` };
}

const AttachInput = z.object({
  propertyId: z.uuid(),
  photos: z
    .array(
      z.object({
        // Must sit under the caller's own folder; re-checked server-side below.
        storagePath: z.string().min(3).max(500),
        width: z.number().int().min(1).max(20000).optional(),
        height: z.number().int().min(1).max(20000).optional(),
        altText: z.string().trim().max(300).optional(),
      }),
    )
    .min(1)
    .max(30),
});

export type AttachResult =
  | { ok: true; photos: { id: string; storagePath: string; isCover: boolean }[] }
  | { ok: false; error: string };

export async function attachPhotosAction(
  input: z.infer<typeof AttachInput>,
): Promise<AttachResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to add photos." };

  const parsed = AttachInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Those photos could not be saved." };
  }

  /**
   * Every path must start with this caller's own id.
   *
   * Without this check a host could attach somebody else's uploaded object to
   * their own listing — the storage policy governs who may WRITE a file, not
   * which file a database row may point at. The bucket is public, so the
   * consequence is republishing another person's photograph under your
   * listing.
   */
  const prefix = `${session.userId}/`;
  const foreign = parsed.data.photos.find((p) => !p.storagePath.startsWith(prefix));
  if (foreign) {
    return { ok: false, error: "Those files were not uploaded by you." };
  }

  const limit = await rateLimit("listing:save", session.userId);
  if (!limit.success) return { ok: false, error: "Too many uploads at once. Give it a moment." };

  const supabase = await createClient();

  // Append after whatever is already there, so an upload does not reshuffle
  // an order the host has already arranged.
  const { count } = await supabase
    .from("property_photos")
    .select("id", { count: "exact", head: true })
    .eq("property_id", parsed.data.propertyId);

  const base = count ?? 0;

  const { data, error } = await supabase
    .from("property_photos")
    .insert(
      parsed.data.photos.map((photo, index) => ({
        property_id: parsed.data.propertyId,
        storage_path: photo.storagePath,
        width: photo.width ?? null,
        height: photo.height ?? null,
        // jsonb, keyed by locale — not a bare string. See 0035.
        alt_text: photo.altText ? { en: photo.altText } : {},
        sort_order: base + index,
      })),
    )
    .select("id, storage_path, is_cover");

  if (error) {
    console.error("attachPhotosAction:", error.message);
    if (/duplicate key/i.test(error.message)) {
      return { ok: false, error: "Some of those photos are already on this listing." };
    }
    if (/42501|row-level security/i.test(error.message)) {
      return { ok: false, error: "You don't have permission to add photos to this listing." };
    }
    return { ok: false, error: "We couldn't save those photos. Try again." };
  }

  revalidatePath(`/host/listings/${parsed.data.propertyId}`);

  return {
    ok: true,
    photos: (data ?? []).map((row) => ({
      id: row.id,
      storagePath: row.storage_path,
      isCover: row.is_cover,
    })),
  };
}

/* -------------------------------------------------------------------------- */

export type PhotoActionResult = { ok: true } | { ok: false; error: string };

export async function deletePhotoAction(photoId: string): Promise<PhotoActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to change photos." };
  if (!z.uuid().safeParse(photoId).success) return { ok: false, error: "Unknown photo." };

  const supabase = await createClient();

  // Read the path before deleting the row — afterwards there is nothing left
  // to tell us which object to remove, and the file would linger in the
  // bucket forever, still publicly readable.
  const { data: photo } = await supabase
    .from("property_photos")
    .select("storage_path, property_id")
    .eq("id", photoId)
    .maybeSingle();

  if (!photo) return { ok: false, error: "That photo is no longer there." };

  const { error } = await supabase.from("property_photos").delete().eq("id", photoId);

  if (error) {
    console.error("deletePhotoAction:", error.message);
    return { ok: false, error: "We couldn't remove that photo." };
  }

  /**
   * The object goes too, after the row.
   *
   * This order matters: if removing the file succeeded and the row delete
   * then failed, the listing would reference an image that 404s. A leftover
   * file with no row is wasted storage; a row with no file is a broken
   * listing page.
   */
  const { error: storageError } = await supabase.storage
    .from("property-photos")
    .remove([photo.storage_path]);

  if (storageError) {
    // Not surfaced to the host: the photo IS gone from their listing, which is
    // what they asked for. The orphaned object is our problem, not theirs.
    console.error("deletePhotoAction: orphaned object", photo.storage_path, storageError.message);
  }

  revalidatePath(`/host/listings/${photo.property_id}`);
  return { ok: true };
}

export async function setCoverPhotoAction(photoId: string): Promise<PhotoActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to change photos." };
  if (!z.uuid().safeParse(photoId).success) return { ok: false, error: "Unknown photo." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_photo_cover", { p_photo_id: photoId });

  if (error) {
    console.error("setCoverPhotoAction:", error.message);
    if (/42501|insufficient_privilege/i.test(error.message)) {
      return { ok: false, error: "You don't have permission to change this listing." };
    }
    return { ok: false, error: "We couldn't set that as the cover." };
  }

  revalidatePath("/host/listings");
  return { ok: true };
}

export async function reorderPhotosAction(
  propertyId: string,
  orderedIds: string[],
): Promise<PhotoActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to change photos." };
  if (!z.uuid().safeParse(propertyId).success) return { ok: false, error: "Unknown listing." };
  if (!orderedIds.every((id) => z.uuid().safeParse(id).success)) {
    return { ok: false, error: "Unknown photo in that order." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("reorder_photos", {
    p_property_id: propertyId,
    p_ids: orderedIds,
  });

  if (error) {
    console.error("reorderPhotosAction:", error.message);
    return { ok: false, error: "We couldn't save that order." };
  }

  revalidatePath(`/host/listings/${propertyId}`);
  return { ok: true };
}

const AltTextInput = z.object({
  photoId: z.uuid(),
  altText: z.string().trim().max(300),
});

export async function setPhotoAltTextAction(
  input: z.infer<typeof AltTextInput>,
): Promise<PhotoActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to change photos." };

  const parsed = AltTextInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That description is too long." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("property_photos")
    .update({ alt_text: parsed.data.altText ? { en: parsed.data.altText } : {} })
    .eq("id", parsed.data.photoId);

  if (error) {
    console.error("setPhotoAltTextAction:", error.message);
    return { ok: false, error: "We couldn't save that description." };
  }

  return { ok: true };
}

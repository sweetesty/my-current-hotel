/**
 * Turning a stored object path into something an <img> can load.
 *
 * `profiles.avatar_path` holds a PATH — `<user-id>/<uuid>.webp` — not a URL.
 * While every account had a null avatar that distinction never surfaced; the
 * first successful upload turned it into a real value and next/image threw
 * `Failed to construct 'URL': Invalid URL` on every signed-in page, because
 * the header renders an avatar on all of them.
 *
 * Kept here rather than inlined so the several query modules that read
 * avatar_path cannot disagree about it.
 */
const BASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

export function publicStorageUrl(bucket: string, path: string | null | undefined): string {
  if (!path) return "";

  /**
   * Already a URL — leave it alone.
   *
   * Seeded profiles carry absolute https URLs to stock photography, and
   * prefixing those with the storage base would break every one of them.
   */
  if (/^https?:\/\//i.test(path) || path.startsWith("blob:") || path.startsWith("data:")) {
    return path;
  }

  if (!BASE) return "";

  // Each segment is encoded separately so the slashes survive while spaces
  // and other awkward characters in a filename do not.
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${BASE}/storage/v1/object/public/${bucket}/${encoded}`;
}

/** Avatars live in one bucket; this is the only caller shape that matters. */
export function avatarUrl(path: string | null | undefined): string {
  return publicStorageUrl("avatars", path);
}

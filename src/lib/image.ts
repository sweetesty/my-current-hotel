/**
 * Preparing an image for upload, in the browser.
 *
 * Shared by the listing editor's uploader and the onboarding wizard's. Both
 * need the same two things, and one of them is a privacy control rather than
 * an optimisation — so it must not exist in only one of them.
 */

export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Below this a photo looks soft on a listing page, so it is worth refusing. */
export const MIN_IMAGE_EDGE = 1024;
/** An avatar is shown at 96px; anything legible at that size is fine. */
export const MIN_AVATAR_EDGE = 128;

export type PreparedImage = { blob: Blob; width: number; height: number; type: string };

/**
 * Re-encodes an image, which STRIPS EXIF.
 *
 * The UI has always told hosts "we strip location data from every upload" and
 * nothing did. A photo taken on a phone carries GPS coordinates in EXIF and
 * the bucket is public — so a host photographing their own living room was
 * publishing its exact position, having been told the opposite.
 *
 * Drawing to a canvas and exporting keeps only pixels. EXIF, GPS, device make
 * and model, and the capture time do not survive a repaint. There is no flag
 * to forget and no library version to keep current.
 *
 * The resize is a second benefit: a 4000px phone photo is roughly four times
 * the pixels any listing page displays, and on mobile data those bytes cost a
 * guest real money.
 */
export async function prepareImage(
  file: File,
  maxEdge = 2560,
  /**
   * Smallest acceptable edge.
   *
   * Defaults to the listing-photography rule, where a 400px image of a
   * bedroom genuinely is too poor to publish. An avatar is a different
   * question entirely — it renders at 96px at its largest and 24px in the
   * header — so holding profile photos to 1024px rejected ordinary, perfectly
   * usable pictures with "That photo could not be processed", which does not
   * even hint at the real reason.
   */
  minEdge = MIN_IMAGE_EDGE,
): Promise<PreparedImage> {
  const url = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new window.Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("unreadable"));
      image.src = url;
    });

    if (Math.min(img.naturalWidth, img.naturalHeight) < minEdge) {
      throw new Error("too-small");
    }

    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.round(img.naturalWidth * scale);
    const height = Math.round(img.naturalHeight * scale);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no-canvas");
    context.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      // 0.85 is roughly where further quality stops being visible on a
      // photograph while the file keeps getting smaller.
      canvas.toBlob(resolve, "image/webp", 0.85),
    );
    if (!blob) throw new Error("encode-failed");

    return { blob, width, height, type: "image/webp" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Why a file was refused, in words a host can act on. */
export function describeImageProblem(file: File): string | null {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
    return "JPEG, PNG, WebP or AVIF only";
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return "larger than 10MB";
  }
  return null;
}

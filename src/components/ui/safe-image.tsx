"use client";

import * as React from "react";
import Image, { type ImageProps } from "next/image";
import { ImageOff } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * next/image with a graceful failure mode.
 *
 * Remote stock photography occasionally 404s. A broken-image icon in a premium
 * product reads as neglect, so we fall back to a branded gradient that still
 * carries the alt text to assistive tech.
 */
/**
 * Can next/image actually load this string?
 *
 * Answered by attempting the parse rather than matching its shape. A regex
 * for "starts with https:// or /" looks equivalent and is not — it waves
 * through `https://`, `//`, a path with a stray space, and anything else that
 * merely begins correctly, and each of those still throws inside <Image>.
 *
 * The distinction matters more than usual here because the failure is a
 * render-time crash that takes the whole page down, not a broken thumbnail.
 * next/image accepts exactly two forms, so both are tested:
 *
 *   absolute   — must construct as a URL on its own
 *   relative   — must start with "/" and construct against any base
 */
function isRenderable(src: string): boolean {
  if (src.startsWith("blob:") || src.startsWith("data:")) return true;

  if (src.startsWith("/")) {
    // "//host/path" is protocol-relative, which next/image rejects.
    if (src.startsWith("//")) return false;
    try {
      new URL(src, "http://n");
      return true;
    } catch {
      return false;
    }
  }

  try {
    const parsed = new URL(src);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function SafeImage({
  className,
  wrapperClassName,
  alt,
  ...props
}: ImageProps & { wrapperClassName?: string }) {
  const [failed, setFailed] = React.useState(false);

  /**
   * A new `src` gets a fresh chance.
   *
   * `failed` used to latch for the life of the component. A brand-new account
   * renders this with no avatar, which marks it failed — and then uploading a
   * photo left the broken-image fallback sitting there, despite the upload
   * having succeeded and the toast saying "Photo updated". Only a full reload
   * cleared it.
   *
   * Reset during render rather than in an effect, so the new image paints in
   * the same pass instead of flashing the fallback first.
   */
  const [lastSrc, setLastSrc] = React.useState(props.src);
  if (props.src !== lastSrc) {
    setLastSrc(props.src);
    if (failed) setFailed(false);
  }

  /**
   * No source at all is a failure, not something to hand to next/image.
   *
   * `profiles.avatar_path` is null until somebody uploads a photo, and the
   * query layer maps that to "". Passing an empty string to <Image> makes the
   * browser re-request the current PAGE as the image — Next warns about
   * exactly this — and then throws for a missing `src`. Every signed-in page
   * renders an avatar in its header, so a brand-new account hit it on every
   * screen.
   *
   * Treated as failed rather than guarded at each call site: there are
   * dozens, and the whole point of this component is that callers do not have
   * to think about a missing image.
   */
  const missing =
    props.src === "" || props.src === null || typeof props.src === "undefined";

  /**
   * A string that next/image cannot parse is treated as missing, not passed on.
   *
   * next/image accepts an absolute URL or a root-relative path, and THROWS for
   * anything else — a render-time crash that takes the whole page down, not a
   * broken thumbnail. Storage columns hold paths like
   * `<uid>/<uuid>.webp`, so every query that forgets to convert one turns into
   * a white screen somewhere else entirely.
   *
   * Converting in the query layer is still the right fix and is done. This is
   * the backstop, because the failure mode is so far out of proportion to the
   * mistake: a missing avatar should never be able to break a page.
   */
  const unusable = typeof props.src === "string" && props.src !== "" && !isRenderable(props.src);

  if (unusable && process.env.NODE_ENV !== "production") {
    // Loud in development, silent in production: this is a bug to fix at the
    // source, but not one worth logging on every render for a visitor.
    console.warn(
      `SafeImage: unusable src ${JSON.stringify(props.src)} — a storage path reached the UI without being converted to a URL.`,
    );
  }

  if (failed || missing || unusable) {
    return (
      <div
        className={cn(
          "flex items-center justify-center bg-gradient-to-br from-brand-100 to-brand-200 dark:from-brand-900 dark:to-brand-800",
          wrapperClassName,
          className,
        )}
        role="img"
        aria-label={alt}
      >
        <ImageOff className="size-6 text-brand-600/40 dark:text-brand-300/40" aria-hidden />
      </div>
    );
  }

  return (
    <Image
      alt={alt}
      className={cn(className)}
      onError={() => setFailed(true)}
      {...props}
    />
  );
}

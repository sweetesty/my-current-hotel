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
export function SafeImage({
  className,
  wrapperClassName,
  alt,
  ...props
}: ImageProps & { wrapperClassName?: string }) {
  const [failed, setFailed] = React.useState(false);

  if (failed) {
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

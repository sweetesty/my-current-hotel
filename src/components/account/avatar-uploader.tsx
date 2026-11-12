"use client";

import * as React from "react";
import { Camera } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SafeImage } from "@/components/ui/safe-image";
import { MIN_AVATAR_EDGE, describeImageProblem, prepareImage } from "@/lib/image";
import { createClient } from "@/lib/supabase/client";
import { saveAvatarAction } from "@/server/actions/avatar";

/**
 * Profile photo upload.
 *
 * The button here used to be:
 *
 *     onClick={() => toast.message("Uploads connect once Supabase Storage is
 *                                   wired up.")}
 *
 * Storage had in fact been wired up for some time. The `avatars` bucket
 * existed with all four policies — public read, owner insert, update and
 * delete — and `profiles.avatar_path` was there to hold the result. Nothing
 * ever called any of it, so every account kept the default silhouette while
 * the screen said a clear face photo helps hosts accept your requests.
 *
 * Uploads go straight from the browser to Storage rather than through a
 * Server Action: actions are capped at a 1MB body and a phone photograph is
 * routinely several times that.
 */
export function AvatarUploader({
  initialUrl,
  displayName,
  userId,
}: {
  initialUrl: string;
  displayName: string;
  userId: string;
}) {
  const [busy, setBusy] = React.useState(false);
  /**
   * What is on screen right now — the saved URL, or a local blob while the
   * new one propagates.
   *
   * A blob URL is used rather than re-reading the public URL because the CDN
   * can serve the previous image for a short while after an overwrite, which
   * looks exactly like the upload having failed.
   */
  const [shown, setShown] = React.useState(initialUrl);
  const [blobUrl, setBlobUrl] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);

  async function upload(file: File) {
    const problem = describeImageProblem(file);
    if (problem) {
      toast.error("That photo won't work", { description: problem });
      return;
    }

    setBusy(true);

    try {
      /**
       * Re-encoded through a canvas, which keeps only pixels.
       *
       * EXIF on a phone photograph routinely carries GPS. A profile picture
       * is PUBLIC — the avatars bucket is world-readable so hosts can see who
       * is asking to stay — so publishing the coordinates it was taken at
       * would hand out somebody's home address.
       *
       * 512px: this is shown at 96px at its largest, and at 24px in the
       * header.
       */
      const prepared = await prepareImage(file, 512, MIN_AVATAR_EDGE);

      const supabase = createClient();
      /**
       * A fresh filename each time, not a fixed one.
       *
       * Overwriting `<uid>/avatar.webp` leaves every cached copy — CDN,
       * browser, other people's loaded pages — pointing at a URL whose
       * content silently changed. A new name makes the new photo a new URL,
       * which is what makes it appear immediately.
       */
      const path = `${userId}/${crypto.randomUUID()}.webp`;

      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(path, prepared.blob, { contentType: prepared.type, upsert: false });

      if (uploadError) {
        toast.error("Your photo did not upload", { description: uploadError.message });
        return;
      }

      /**
       * The profile row is updated through a Server Action.
       *
       * A file sitting in a bucket that no profile points at is invisible —
       * the upload has to be followed by the write that makes it the person's
       * photo, and that write also tidies away whatever it replaced.
       */
      const res = await saveAvatarAction({ path });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      const preview = URL.createObjectURL(prepared.blob);
      setBlobUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return preview;
      });
      setShown(preview);

      toast.success("Photo updated");
    } catch (err) {
      /**
       * Say WHICH thing went wrong.
       *
       * This was a bare `catch` with one generic line, which is how a photo
       * being a few pixels under an arbitrary minimum turned into "That photo
       * could not be processed" — a message that gives somebody nothing to
       * act on and no reason to suspect the limit was the problem.
       */
      const reason = err instanceof Error ? err.message : "";
      toast.error("That photo could not be used", {
        description:
          reason === "too-small"
            ? `Too small — it needs to be at least ${MIN_AVATAR_EDGE}px on its shortest side.`
            : reason === "unreadable"
              ? "The file could not be opened as an image. Try a JPEG or PNG."
              : "Something went wrong preparing it. Try a different photo.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-5">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
          // Reset so re-picking the same file fires onChange again.
          e.target.value = "";
        }}
      />

      <span className="relative flex size-24 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
        <SafeImage
          src={shown}
          alt={`${displayName}'s profile photo`}
          fill
          sizes="96px"
          className="object-cover"
          wrapperClassName="absolute inset-0"
          /*
           * A blob URL cannot go through the Next image optimiser — it is not
           * a URL the server can fetch. Unoptimised only while showing the
           * local preview; the saved URL optimises as normal.
           */
          unoptimized={shown.startsWith("blob:")}
        />
      </span>

      <div className="space-y-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          leadingIcon={<Camera aria-hidden />}
          loading={busy}
          loadingText="Uploading…"
          onClick={() => inputRef.current?.click()}
        >
          Change photo
        </Button>
        <p className="text-body-sm text-fg-muted">
          JPG, PNG or WebP. Up to 10 MB. Location data is stripped on upload.
        </p>
      </div>
    </div>
  );
}

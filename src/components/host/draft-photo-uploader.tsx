"use client";

import * as React from "react";
import { CloudUpload, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SafeImage } from "@/components/ui/safe-image";
import {
  ACCEPTED_IMAGE_TYPES,
  describeImageProblem,
  prepareImage,
} from "@/lib/image";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * Photo upload DURING onboarding, before the property exists.
 *
 * The wizard's photos step was a decorative drop zone whose click handler ran
 * `photoCount: count + 3` — three imaginary photos per click. The step could
 * therefore report itself complete with no files anywhere, and a listing
 * reached review with nothing to show.
 *
 * WHY THIS IS SEPARATE FROM PhotoUploader
 *
 * There is no property_id yet: the property row is created by
 * create_listing_from_draft at the very end. So there is nothing for a
 * property_photos row to reference, and the ownership trigger in 0036 would
 * reject one anyway.
 *
 * Files are uploaded to the host's own folder under `drafts/`, and only the
 * storage paths are kept in the draft. submitListingAction attaches them once
 * the property exists. The bytes are uploaded at the moment the host chooses
 * them — not held in memory until the end — because a wizard that loses
 * twelve photographs when a tab closes is worse than one that uploads early.
 */

export type DraftPhoto = { path: string; url: string; width: number; height: number };

export function DraftPhotoUploader({
  value,
  onChange,
}: {
  value: DraftPhoto[];
  onChange: (photos: DraftPhoto[]) => void;
}) {
  const [busy, setBusy] = React.useState(0);
  const [dragOver, setDragOver] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  async function upload(fileList: FileList | File[]) {
    const files = Array.from(fileList);

    const rejected = files
      .map((file) => ({ file, problem: describeImageProblem(file) }))
      .filter((entry) => entry.problem);

    for (const { file, problem } of rejected) {
      toast.error(`${file.name} was not added`, { description: problem ?? undefined });
    }

    const valid = files.filter((file) => !describeImageProblem(file));
    if (valid.length === 0) return;

    const supabase = await Promise.resolve(createClient());
    const { data: auth } = await supabase.auth.getUser();
    const userId = auth.user?.id;

    if (!userId) {
      toast.error("Sign in again", { description: "Your session expired while you were working." });
      return;
    }

    setBusy(valid.length);
    const added: DraftPhoto[] = [];

    for (const file of valid) {
      let prepared;
      try {
        prepared = await prepareImage(file);
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : "";
        toast.error(`${file.name} was not added`, {
          description:
            reason === "too-small"
              ? "Smaller than 1024px on its shortest side — it will look soft on your listing."
              : "The file could not be read. Try exporting it again.",
        });
        setBusy((n) => Math.max(0, n - 1));
        continue;
      }

      /**
       * `drafts/` keeps unfinished uploads distinguishable from a live
       * listing's photos, so they can be swept up later if a host abandons
       * the wizard. The first folder is still the user id, which is what the
       * storage policy checks.
       */
      const path = `${userId}/drafts/${crypto.randomUUID()}.webp`;

      const { error } = await supabase.storage
        .from("property-photos")
        .upload(path, prepared.blob, {
          contentType: prepared.type,
          cacheControl: "31536000",
          upsert: false,
        });

      setBusy((n) => Math.max(0, n - 1));

      if (error) {
        toast.error(`${file.name} did not upload`, { description: error.message });
        continue;
      }

      const { data } = supabase.storage.from("property-photos").getPublicUrl(path);
      added.push({ path, url: data.publicUrl, width: prepared.width, height: prepared.height });
    }

    if (added.length) {
      onChange([...value, ...added]);
      toast.success(added.length === 1 ? "Photo added" : `${added.length} photos added`);
    }
  }

  async function remove(path: string) {
    onChange(value.filter((photo) => photo.path !== path));
    // Removed from storage too — an abandoned draft should not leave files
    // sitting in a public bucket indefinitely.
    const supabase = createClient();
    await supabase.storage.from("property-photos").remove([path]);
  }

  function makeCover(path: string) {
    const photo = value.find((p) => p.path === path);
    if (!photo) return;
    // The cover is simply the first photo, here and in the editor. One
    // concept, not a separate flag the two screens could disagree about.
    onChange([photo, ...value.filter((p) => p.path !== path)]);
  }

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files?.length) void upload(e.dataTransfer.files);
        }}
        className={cn(
          "rounded-xl border-2 border-dashed p-8 text-center transition-colors",
          dragOver ? "border-brand bg-brand-subtle" : "border-border bg-bg-subtle",
        )}
      >
        <CloudUpload className="mx-auto size-7 text-fg-muted" aria-hidden />
        <p className="mt-3 text-body font-medium text-fg">Drag photos here, or choose files</p>
        <p className="mt-1 text-body-sm text-fg-muted">
          JPEG, PNG, WebP or AVIF · up to 10MB each · at least 1024px on the shortest side
        </p>

        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES.join(",")}
          multiple
          className="sr-only"
          onChange={(e) => {
            if (e.target.files?.length) void upload(e.target.files);
            e.target.value = "";
          }}
        />

        <Button
          type="button"
          variant="secondary"
          className="mt-4"
          loading={busy > 0}
          loadingText={`Uploading ${busy}…`}
          onClick={() => inputRef.current?.click()}
        >
          Choose photos
        </Button>
      </div>

      {value.length > 0 && (
        <>
          <p className="text-body-sm text-fg-muted">
            {value.length} photo{value.length === 1 ? "" : "s"}
            {value.length < 6 && (
              <span className="text-warning-fg"> · {6 - value.length} more needed</span>
            )}
          </p>

          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {value.map((photo, index) => (
              <li
                key={photo.path}
                className="group overflow-hidden rounded-lg border border-border bg-surface"
              >
                <div className="relative h-28 bg-bg-muted">
                  <SafeImage
                    src={photo.url}
                    alt=""
                    fill
                    sizes="200px"
                    className="object-cover"
                    wrapperClassName="absolute inset-0"
                  />
                  {index === 0 && (
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-brand px-2 py-0.5 text-caption font-semibold text-brand-fg">
                      Cover
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 p-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={index === 0}
                    aria-label="Make this the cover photo"
                    leadingIcon={<Star aria-hidden />}
                    onClick={() => makeCover(photo.path)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-danger-fg"
                    aria-label="Remove this photo"
                    leadingIcon={<Trash2 aria-hidden />}
                    onClick={() => void remove(photo.path)}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

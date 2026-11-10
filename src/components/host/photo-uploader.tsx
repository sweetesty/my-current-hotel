"use client";

import * as React from "react";
import { CloudUpload, GripVertical, Star, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { SafeImage } from "@/components/ui/safe-image";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import {
  attachPhotosAction,
  deletePhotoAction,
  photoUploadPrefixAction,
  reorderPhotosAction,
  setCoverPhotoAction,
  setPhotoAltTextAction,
} from "@/server/actions/photos";

/**
 * Uploading property photos.
 *
 * The files go STRAIGHT from the browser to Supabase Storage, not through a
 * Server Action: actions carry a 1MB body by default and the bucket accepts
 * 10MB, so a normal photograph would fail. The browser's own session is what
 * authorises the write — `property_photos_host_write` restricts it to
 * `<user-id>/…` and requires the host role — and only the resulting paths are
 * sent to the server to be recorded.
 */

export type PhotoRow = {
  id: string;
  storagePath: string;
  url: string;
  altText: string;
  isCover: boolean;
};

const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const MAX_BYTES = 10 * 1024 * 1024;

export function PhotoUploader({
  propertyId,
  initialPhotos = [],
}: {
  propertyId: string;
  initialPhotos?: PhotoRow[];
}) {
  const [photos, setPhotos] = React.useState<PhotoRow[]>(initialPhotos);
  const [uploading, setUploading] = React.useState<string[]>([]);
  const [dragOver, setDragOver] = React.useState(false);
  const [dragIndex, setDragIndex] = React.useState<number | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  /**
   * Re-encodes the image, which STRIPS EXIF.
   *
   * The editor has always told hosts "we strip location data from every
   * upload", and nothing did. A photo taken on a phone carries GPS
   * coordinates in EXIF, and the bucket is public — so a host photographing
   * their own living room was publishing the exact position of their home,
   * having been told the opposite.
   *
   * Drawing to a canvas and exporting keeps only pixels: EXIF, GPS, device
   * make and model, and the capture timestamp are all discarded, because none
   * of them survive a repaint. The resize is a bonus — a 4000px photo from a
   * phone is four times the pixels any listing page displays, and bytes cost
   * a guest on mobile data real money.
   */
  async function normalise(
    file: File,
  ): Promise<{ blob: Blob; width: number; height: number; type: string }> {
    const MAX_EDGE = 2560;
    const url = URL.createObjectURL(file);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new window.Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("unreadable"));
        image.src = url;
      });

      const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
      const width = Math.round(img.naturalWidth * scale);
      const height = Math.round(img.naturalHeight * scale);

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no canvas");
      context.drawImage(img, 0, 0, width, height);

      const blob = await new Promise<Blob | null>((resolve) =>
        // 0.85 is the usual point where further quality stops being visible
        // on a photograph but the file keeps shrinking.
        canvas.toBlob(resolve, "image/webp", 0.85),
      );
      if (!blob) throw new Error("encode failed");

      return { blob, width, height, type: "image/webp" };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function upload(fileList: FileList | File[]) {
    const files = Array.from(fileList);

    /**
     * Rejected before anything is sent.
     *
     * The bucket enforces both of these too, but a 400 from storage arrives
     * after the whole file has been uploaded — on a Nigerian mobile
     * connection that is a real cost paid for nothing.
     */
    const tooBig = files.filter((f) => f.size > MAX_BYTES);
    const wrongType = files.filter((f) => !ACCEPTED.includes(f.type));

    if (tooBig.length) {
      toast.error(tooBig.length === 1 ? "That photo is too large" : "Some photos are too large", {
        description: `Keep each one under 10MB. ${tooBig.map((f) => f.name).join(", ")}`,
      });
    }
    if (wrongType.length) {
      toast.error("Unsupported file type", {
        description: `JPEG, PNG, WebP or AVIF only. ${wrongType.map((f) => f.name).join(", ")}`,
      });
    }

    const valid = files.filter((f) => f.size <= MAX_BYTES && ACCEPTED.includes(f.type));
    if (valid.length === 0) return;

    const prefixResult = await photoUploadPrefixAction(propertyId);
    if (!prefixResult.ok) {
      toast.error("Cannot upload", { description: prefixResult.error });
      return;
    }

    setUploading(valid.map((f) => f.name));

    const supabase = createClient();
    const uploaded: { storagePath: string; width?: number; height?: number }[] = [];

    for (const file of valid) {
      let prepared: { blob: Blob; width: number; height: number; type: string };
      try {
        prepared = await normalise(file);
      } catch {
        // Uploading the original would publish its EXIF, so a file we cannot
        // re-encode is refused rather than sent as-is.
        toast.error(`Could not read ${file.name}`, {
          description: "The file may be damaged. Try exporting it again.",
        });
        continue;
      }

      /**
       * A random name, not the original.
       *
       * Original filenames leak things — "IMG_20240714_lagos_flat_mum.jpg" —
       * and collide between hosts. The bucket is public, so the path is
       * effectively published.
       */
      const storagePath = `${prefixResult.prefix}/${crypto.randomUUID()}.webp`;

      const { error } = await supabase.storage
        .from("property-photos")
        .upload(storagePath, prepared.blob, {
          contentType: prepared.type,
          cacheControl: "31536000",
          upsert: false,
        });

      if (error) {
        toast.error(`Could not upload ${file.name}`, { description: error.message });
        continue;
      }

      uploaded.push({ storagePath, width: prepared.width, height: prepared.height });
    }

    setUploading([]);

    if (uploaded.length === 0) return;

    // One call for the batch. Recording each separately would leave a partial
    // set attached if the tab closed halfway.
    const attached = await attachPhotosAction({ propertyId, photos: uploaded });

    if (!attached.ok) {
      toast.error("Uploaded, but not saved", { description: attached.error });
      return;
    }

    const base = supabase.storage.from("property-photos").getPublicUrl("").data.publicUrl;
    setPhotos((current) => [
      ...current,
      ...attached.photos.map((p) => ({
        id: p.id,
        storagePath: p.storagePath,
        url: `${base}${p.storagePath}`,
        altText: "",
        isCover: p.isCover,
      })),
    ]);

    toast.success(
      uploaded.length === 1 ? "Photo added" : `${uploaded.length} photos added`,
      { description: "Drag to reorder. The first one is what guests see in search." },
    );
  }

  async function remove(id: string) {
    const previous = photos;
    setPhotos((p) => p.filter((x) => x.id !== id));

    const result = await deletePhotoAction(id);
    if (!result.ok) {
      // Put it back rather than leaving the host believing it is gone.
      setPhotos(previous);
      toast.error("Not removed", { description: result.error });
    }
  }

  async function makeCover(id: string) {
    const previous = photos;
    setPhotos((p) => p.map((x) => ({ ...x, isCover: x.id === id })));

    const result = await setCoverPhotoAction(id);
    if (!result.ok) {
      setPhotos(previous);
      toast.error("Not changed", { description: result.error });
    }
  }

  async function commitOrder(next: PhotoRow[]) {
    setPhotos(next);
    const result = await reorderPhotosAction(propertyId, next.map((p) => p.id));
    if (!result.ok) toast.error("Order not saved", { description: result.error });
  }

  function handleDrop(index: number) {
    if (dragIndex === null || dragIndex === index) return;
    const next = [...photos];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(index, 0, moved!);
    setDragIndex(null);
    void commitOrder(next);
  }

  const needsAlt = photos.filter((p) => !p.altText).length;

  return (
    <div className="space-y-5">
      {/* ------------------------------------------------------- drop zone */}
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
        <CloudUpload className="mx-auto size-8 text-fg-muted" aria-hidden />
        <p className="mt-3 text-body font-medium text-fg">Drag photos here, or choose files</p>
        <p className="mt-1 text-body-sm text-fg-muted">
          JPEG, PNG, WebP or AVIF. Up to 10MB each. Landscape photos show best.
        </p>

        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED.join(",")}
          multiple
          className="sr-only"
          onChange={(e) => {
            if (e.target.files?.length) void upload(e.target.files);
            // Reset so choosing the same file twice still fires a change.
            e.target.value = "";
          }}
        />

        <Button
          type="button"
          variant="secondary"
          className="mt-4"
          loading={uploading.length > 0}
          loadingText={`Uploading ${uploading.length}…`}
          onClick={() => inputRef.current?.click()}
        >
          Choose photos
        </Button>
      </div>

      {/* ----------------------------------------------------- the gallery */}
      {photos.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-body-sm text-fg-muted">
              {photos.length} photo{photos.length === 1 ? "" : "s"}
              {photos.length < 6 && (
                <span className="text-warning-fg"> · at least 6 needed to publish</span>
              )}
            </p>
            {needsAlt > 0 && (
              <p className="text-body-sm text-fg-subtle">
                {needsAlt} still need a description
              </p>
            )}
          </div>

          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {photos.map((photo, index) => (
              <li
                key={photo.id}
                draggable
                onDragStart={() => setDragIndex(index)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDrop(index)}
                className={cn(
                  "group overflow-hidden rounded-lg border border-border bg-surface",
                  dragIndex === index && "opacity-50",
                )}
              >
                <div className="relative h-40 bg-bg-muted">
                  <SafeImage
                    src={photo.url}
                    alt={photo.altText || ""}
                    fill
                    sizes="(max-width: 640px) 100vw, 320px"
                    className="object-cover"
                    wrapperClassName="absolute inset-0"
                  />

                  {photo.isCover && (
                    <span className="absolute left-2 top-2 rounded-full bg-brand px-2.5 py-1 text-caption font-semibold text-brand-fg">
                      Cover
                    </span>
                  )}

                  <span
                    className="absolute right-2 top-2 cursor-grab rounded-md bg-surface/90 p-1.5 text-fg-muted"
                    aria-hidden
                  >
                    <GripVertical className="size-4" />
                  </span>
                </div>

                <div className="space-y-2 p-3">
                  <label className="sr-only" htmlFor={`alt-${photo.id}`}>
                    Describe this photo
                  </label>
                  <Input
                    id={`alt-${photo.id}`}
                    defaultValue={photo.altText}
                    placeholder="Describe this photo"
                    maxLength={300}
                    // Saved on blur, not per keystroke — one write per edit
                    // rather than one per character.
                    onBlur={async (e) => {
                      const altText = e.target.value.trim();
                      if (altText === photo.altText) return;
                      const result = await setPhotoAltTextAction({ photoId: photo.id, altText });
                      if (result.ok) {
                        setPhotos((p) =>
                          p.map((x) => (x.id === photo.id ? { ...x, altText } : x)),
                        );
                      } else {
                        toast.error("Description not saved", { description: result.error });
                      }
                    }}
                  />

                  <div className="flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={photo.isCover}
                      leadingIcon={<Star aria-hidden />}
                      onClick={() => void makeCover(photo.id)}
                    >
                      {photo.isCover ? "Cover photo" : "Make cover"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-danger-fg"
                      leadingIcon={<Trash2 aria-hidden />}
                      onClick={() => void remove(photo.id)}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {photos.length === 0 && uploading.length === 0 && (
        <p className="flex items-start gap-2 text-body-sm text-fg-subtle">
          <X className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          No photos yet. A listing cannot be published without at least six.
        </p>
      )}
    </div>
  );
}

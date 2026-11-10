"use client";

import * as React from "react";
import { Check, CloudUpload, Lock, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * Identity documents.
 *
 * The three drop zones here used to be toggles — `onToggle={() =>
 * patch("verification", { frontUploaded: !v.frontUploaded })}` — so clicking
 * one marked the document "uploaded" without choosing a file. Every host was
 * verified against documents nobody had ever seen, which made the identity
 * check and the payout name-match that depends on it decorative.
 *
 * These go to the identity-docs bucket, which is PRIVATE and write-only for
 * the uploader: a host can put a file in their own folder and cannot read it
 * back, and only an admin can read any of it. That is deliberate — a passport
 * scan is the one thing on this platform that must not be publicly
 * addressable, and the property-photos bucket is public.
 */

const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const MAX_BYTES = 15 * 1024 * 1024;

export type DocumentSlot = "front" | "back" | "selfie";

export function DocumentUploader({
  slot,
  label,
  hint,
  folder,
  uploadedPath,
  onUploaded,
  error,
}: {
  slot: DocumentSlot;
  label: string;
  hint: string;
  /** `<user-id>/identity/<submission>` — supplied so every slot shares one. */
  folder: string;
  uploadedPath?: string;
  onUploaded: (path: string) => void;
  error?: string;
}) {
  const [busy, setBusy] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    if (!ACCEPTED.includes(file.type)) {
      toast.error("Unsupported file", { description: "JPEG, PNG, WebP or PDF only." });
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error("That file is too large", { description: "Keep it under 15MB." });
      return;
    }

    setBusy(true);

    const supabase = createClient();
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
    const path = `${folder}/${slot}.${extension}`;

    /**
     * NOT re-encoded, unlike property photos.
     *
     * The canvas trick that strips EXIF also re-compresses, and a reviewer
     * needs to read the small print on a document. These are not published —
     * the bucket is private — so the EXIF concern that applies to a listing
     * photograph does not apply here.
     */
    const { error: uploadError } = await supabase.storage
      .from("identity-docs")
      .upload(path, file, { upsert: true, contentType: file.type });

    setBusy(false);

    if (uploadError) {
      toast.error(`${label} did not upload`, { description: uploadError.message });
      return;
    }

    onUploaded(path);
    toast.success(`${label} uploaded`);
  }

  const done = Boolean(uploadedPath);

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED.join(",")}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
          e.target.value = "";
        }}
      />

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-label={done ? `Replace ${label}` : `Upload ${label}`}
        className={cn(
          "flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors",
          done
            ? "border-success/40 bg-success-bg"
            : error
              ? "border-danger/40 bg-danger-bg"
              : "border-border bg-bg-subtle hover:border-border-strong",
        )}
      >
        <span
          className={cn(
            "flex size-10 items-center justify-center rounded-full",
            done ? "bg-success text-success-fg" : "bg-bg-muted text-fg-muted",
          )}
        >
          {done ? <Check className="size-5" aria-hidden /> : <CloudUpload className="size-5" aria-hidden />}
        </span>

        <span className="text-body font-medium text-fg">{label}</span>
        <span className="text-body-sm text-fg-muted">
          {busy ? "Uploading…" : done ? "Uploaded · tap to replace" : hint}
        </span>
      </button>

      {error && !done && (
        <p role="alert" className="mt-2 text-body-sm text-danger-fg">
          {error}
        </p>
      )}
    </div>
  );
}

/** The three slots together, with the reassurance that belongs beside them. */
export function IdentityDocuments({
  folder,
  value,
  onChange,
  errors,
}: {
  folder: string;
  value: Partial<Record<DocumentSlot, string>>;
  onChange: (next: Partial<Record<DocumentSlot, string>>) => void;
  errors?: Partial<Record<DocumentSlot, string>>;
}) {
  const set = (slot: DocumentSlot) => (path: string) => onChange({ ...value, [slot]: path });

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <DocumentUploader
          slot="front"
          label="Front of document"
          hint="JPG, PNG or PDF, under 15MB"
          folder={folder}
          uploadedPath={value.front}
          onUploaded={set("front")}
          error={errors?.front}
        />
        <DocumentUploader
          slot="back"
          label="Back of document"
          hint="Only if your document has one"
          folder={folder}
          uploadedPath={value.back}
          onUploaded={set("back")}
          error={errors?.back}
        />
        <DocumentUploader
          slot="selfie"
          label="Selfie"
          hint="Plain background, no filters"
          folder={folder}
          uploadedPath={value.selfie}
          onUploaded={set("selfie")}
          error={errors?.selfie}
        />
      </div>

      <p className="flex items-start gap-2 text-body-sm text-fg-subtle">
        <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        These are stored privately and are visible only to the team member who reviews them. They
        are never shown on your listing, and we cannot read them back ourselves from your browser.
      </p>
    </div>
  );
}

/** Kept so the step can show what is still missing without guessing. */
export function missingDocuments(value: Partial<Record<DocumentSlot, string>>): DocumentSlot[] {
  // `back` is genuinely optional: a passport has none.
  return (["front", "selfie"] as DocumentSlot[]).filter((slot) => !value[slot]);
}

export { X as DocumentRemoveIcon };

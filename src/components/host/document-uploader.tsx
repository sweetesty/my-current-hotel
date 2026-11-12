"use client";

import * as React from "react";
import { Check, CloudUpload, FileText, Lock, X } from "lucide-react";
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

  /**
   * The preview, held as a blob URL made from the local File.
   *
   * It cannot come from storage. `identity-docs` is private and the owner has
   * INSERT, UPDATE and DELETE on their own folder but deliberately no SELECT —
   * write-only is what makes the bucket safe for a passport scan, and reading
   * one back is the admin reviewer's job alone (see 0040).
   *
   * So the preview is of the file the browser already has in hand. That is
   * also the more honest thing to show: it confirms what you just picked is
   * the right page and in focus, which is the question somebody actually has
   * at this moment.
   */
  const [preview, setPreview] = React.useState<{ url: string; isPdf: boolean; name: string } | null>(
    null,
  );

  /**
   * Blob URLs are revoked when they are replaced and on unmount.
   *
   * Each one pins its file in memory until released — a few passport
   * photographs retaken a few times is real memory held for the life of the
   * tab, and the wizard is long.
   */
  React.useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview.url);
    };
  }, [preview]);

  async function upload(file: File) {
    /**
     * Whose folder must be known before anything is written.
     *
     * The wizard resolves it asynchronously — it calls getUser() in an effect
     * and starts with an empty string — so tapping a slot in the first moment
     * on the page built the path "/identity/back.jpg". The first folder
     * segment is then empty rather than the user's id, which is precisely
     * what the bucket's policy checks, and the upload came back as "new row
     * violates row-level security policy".
     *
     * The policy was right. Refusing to write a file into a folder belonging
     * to nobody is the behaviour we want; the mistake was asking it to.
     */
    if (!folder) {
      toast.error("One moment", {
        description: "We are still confirming your account. Try that again in a second.",
      });
      return;
    }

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

    /**
     * A fresh name every time, and NO upsert.
     *
     * This wrote a fixed "<slot>.<ext>" with upsert:true, and every upload by
     * an ordinary guest came back as "new row violates row-level security
     * policy". The policy was not the problem. An upsert must first establish
     * whether the object is already there, and establishing that is a READ —
     * and identity-docs grants the owner no read at all. That is deliberate:
     * the bucket is write-only so a stolen session cannot pull down somebody's
     * passport scan. So the upload asked for the one permission the design
     * exists to withhold.
     *
     * It appeared to work during development only because the account testing
     * it was admin_super, and the admin read policy satisfied that check.
     * Every real host would have hit this. Verified both ways against the
     * live project: with upsert, 403; same user, same folder, fresh name and
     * no upsert, 200.
     *
     * A unique name needs no such check. The previous file is cleaned up
     * below on a best-effort basis.
     */
    const path = `${folder}/${slot}-${crypto.randomUUID()}.${extension}`;
    const previous = uploadedPath;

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
      .upload(path, file, { contentType: file.type });

    setBusy(false);

    if (uploadError) {
      toast.error(`${label} did not upload`, { description: uploadError.message });
      return;
    }

    /**
     * Remove the file this one replaces, best effort.
     *
     * Unique names mean a re-upload no longer overwrites, so without this a
     * host who photographs their ID three times leaves two orphans in a
     * private bucket nobody will ever look in. If the delete is refused the
     * upload still stands — a stray object is untidy, not a failure, and is
     * not worth telling somebody their document did not upload over.
     */
    if (previous && previous !== path) {
      void supabase.storage.from("identity-docs").remove([previous]);
    }

    /**
     * The preview is set only AFTER the upload succeeds.
     *
     * Showing it the moment a file is chosen would mean a failed upload still
     * left a thumbnail sitting in a tile that says "Uploaded" — which is the
     * class of bug that produced the stuck "Uploading…" tile in the first
     * place: the screen asserting something the server never agreed to.
     */
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return {
        url: URL.createObjectURL(file),
        isPdf: file.type === "application/pdf",
        name: file.name,
      };
    });

    onUploaded(path);
    toast.success(`${label} uploaded`);
  }

  const done = Boolean(uploadedPath);

  return (
    /**
     * min-w-0, or a long filename widens the whole page.
     *
     * This is a grid child, and a grid child's min-width is `auto` — it
     * refuses to shrink below its content. A camera roll name like
     * "temp_image_F933D0E0-AF3F-4EAF-A54A-BDC07A341256.webp" is therefore a
     * floor on the tile's width, the tile pushes the grid wider than the
     * card, and the page scrolls sideways. The `truncate` below cannot help
     * until the box is allowed to be narrower than its text.
     *
     * Exactly the fault the Card component had, and the reason the site read
     * as "not mobile responsive": not a missing breakpoint, a box that could
     * not shrink.
     */
    <div className="min-w-0">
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
        // Also while the folder is unknown — see upload().
        disabled={busy || !folder}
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
        {/*
          * The preview replaces the tick, in the same box — it says more than
          * a tick does. A PDF has no renderable thumbnail, so it gets a plain
          * document mark and its filename rather than a broken image frame.
          */}
        {preview && !busy ? (
          preview.isPdf ? (
            <span className="flex size-16 items-center justify-center rounded-md bg-bg-muted text-fg-muted">
              <FileText className="size-7" aria-hidden />
            </span>
          ) : (
            <img
              src={preview.url}
              alt={`${label} you uploaded`}
              className="size-16 rounded-md object-cover ring-1 ring-border"
            />
          )
        ) : (
          <span
            className={cn(
              "flex size-10 items-center justify-center rounded-full",
              done ? "bg-success text-success-fg" : "bg-bg-muted text-fg-muted",
            )}
          >
            {done ? <Check className="size-5" aria-hidden /> : <CloudUpload className="size-5" aria-hidden />}
          </span>
        )}

        <span className="text-body font-medium text-fg">{label}</span>
        <span className="max-w-full truncate text-body-sm text-fg-muted">
          {busy
            ? "Uploading…"
            : preview
              ? `${preview.name} · tap to replace`
              : done
                ? "Uploaded · tap to replace"
                : hint}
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

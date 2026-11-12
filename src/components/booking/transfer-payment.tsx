"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Building2, CheckCircle2, Copy, Info, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/form";
import { formatMoney, type CurrencyCode } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { submitTransferClaimAction } from "@/server/actions/transfer";
import { cn } from "@/lib/utils";

/**
 * Paying by bank transfer.
 *
 * Deliberately not dressed up as a payment screen. The guest moves the money
 * themselves, we cannot see it arrive, and a person has to match the receipt
 * to the bank statement before the booking is confirmed. Every line here says
 * that plainly — the previous option promised "confirms in seconds", which
 * would have been a lie about somebody's holiday.
 *
 * The booking already exists by the time this renders: the hold protects the
 * dates while the guest switches to their banking app, and expire_stale_holds
 * releases them if they never come back.
 */
export function TransferPayment({
  bookingRef,
  amountMinor,
  currency,
  bankDetails,
}: {
  bookingRef: string;
  amountMinor: number;
  currency: CurrencyCode;
  bankDetails: { bankName: string; accountName: string; accountNumber: string };
}) {
  const router = useRouter();

  const [file, setFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [senderName, setSenderName] = React.useState("");
  const [reference, setReference] = React.useState("");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const inputRef = React.useRef<HTMLInputElement>(null);

  // Blob URLs pin their file in memory until released.
  React.useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  function choose(next: File) {
    const ok = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
    if (!ok.includes(next.type)) {
      toast.error("Unsupported file", { description: "JPEG, PNG, WebP or PDF only." });
      return;
    }
    if (next.size > 10 * 1024 * 1024) {
      toast.error("That file is too large", { description: "Keep it under 10MB." });
      return;
    }

    setFile(next);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      // A PDF has no thumbnail; the filename stands in for it below.
      return next.type === "application/pdf" ? null : URL.createObjectURL(next);
    });
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      // Clipboard access can be refused; the number is on screen regardless.
      toast.message(`${what}: ${text}`);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!file) {
      setError("Attach the receipt from your bank so we can match the payment.");
      return;
    }

    setBusy(true);

    try {
      const supabase = createClient();
      const { data: claims } = await supabase.auth.getClaims();
      const userId = claims?.claims?.sub as string | undefined;

      if (!userId) {
        setError("Your session expired. Sign in and try again.");
        return;
      }

      /**
       * Straight to Storage, not through the Server Action.
       *
       * A Server Action body is capped at 1MB and a photograph of a bank
       * receipt is routinely larger. The path is pinned to the uploader's own
       * id, which the storage policy and the RPC both re-check — a claim
       * cannot point at somebody else's file.
       */
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
      const path = `${userId}/${bookingRef}-${Date.now()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("transfer-proofs")
        .upload(path, file, { contentType: file.type, upsert: false });

      if (uploadError) {
        setError(`The receipt did not upload: ${uploadError.message}`);
        return;
      }

      const res = await submitTransferClaimAction({
        bookingRef,
        proofPath: path,
        // The booking's own total. Sent so an admin can see what the guest
        // believed they were paying; settlement never reads it.
        claimedAmountMinor: amountMinor,
        bankReference: reference || undefined,
        senderName: senderName || undefined,
        note: note || undefined,
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }

      setDone(true);
    } finally {
      setBusy(false);
    }
  }

  /* ------------------------------------------------------------- done -- */
  if (done) {
    return (
      <Card>
        <div className="flex flex-col items-center gap-4 px-6 py-14 text-center">
          <CheckCircle2 className="size-10 text-success" aria-hidden />
          <h2 className="text-h2">Receipt received</h2>
          <p className="max-w-md text-body text-fg-muted">
            Your dates are held while we check it against our bank statement. Transfers usually
            clear within a few hours on a working day. You&apos;ll get an email the moment it is
            confirmed — you do not need to do anything else.
          </p>
          <p className="text-body-sm text-fg-subtle">
            Reference <span className="font-mono font-semibold text-fg">{bookingRef}</span>
          </p>
          <div className="mt-2 flex flex-wrap justify-center gap-3">
            <Button onClick={() => router.push(`/trips/${bookingRef}`)}>See your trip</Button>
          </div>
        </div>
      </Card>
    );
  }

  /* ------------------------------------------------------------ form -- */
  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Card>
        <CardHeader
          title="Transfer this amount"
          description="Send it from your own bank, then upload the receipt below."
        />
        <div className="space-y-4 px-5 pb-5">
          <div className="rounded-lg bg-bg-subtle p-4">
            <p className="text-overline text-fg-subtle">Amount</p>
            <p className="text-h2 text-fg tnum">{formatMoney(amountMinor, currency)}</p>
          </div>

          <dl className="divide-y divide-border-subtle rounded-lg border border-border">
            {[
              { label: "Bank", value: bankDetails.bankName, copyable: false },
              { label: "Account name", value: bankDetails.accountName, copyable: true },
              { label: "Account number", value: bankDetails.accountNumber, copyable: true },
              /*
               * The booking reference goes in the transfer narration.
               *
               * It is what lets an admin match a line on the statement to a
               * booking without guessing from the sender's name — which is
               * frequently a company, a parent, or a spelling that matches
               * nothing in our records.
               */
              { label: "Use as reference", value: bookingRef, copyable: true },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3 px-4 py-3">
                <dt className="text-body-sm text-fg-muted">{row.label}</dt>
                <dd className="flex items-center gap-2">
                  <span className="text-body font-medium text-fg tnum">{row.value}</span>
                  {row.copyable && (
                    <button
                      type="button"
                      onClick={() => copy(row.value, row.label)}
                      className="rounded-md p-1.5 text-fg-subtle transition-colors hover:bg-bg-muted hover:text-fg"
                      aria-label={`Copy ${row.label.toLowerCase()}`}
                    >
                      <Copy className="size-3.5" aria-hidden />
                    </button>
                  )}
                </dd>
              </div>
            ))}
          </dl>

          <Alert tone="info" icon={Info}>
            Transfer the exact amount and put <strong>{bookingRef}</strong> in the narration. A
            different amount, or no reference, means we have to come back to you before we can
            confirm.
          </Alert>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Upload your receipt"
          description="A screenshot from your banking app is fine."
        />
        <div className="space-y-4 px-5 pb-5">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="sr-only"
            onChange={(e) => {
              const next = e.target.files?.[0];
              if (next) choose(next);
              e.target.value = "";
            }}
          />

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className={cn(
              "flex w-full flex-col items-center gap-3 rounded-xl border-2 border-dashed p-6 text-center transition-colors",
              file
                ? "border-success/40 bg-success-bg"
                : error && !file
                  ? "border-danger/40 bg-danger-bg"
                  : "border-border bg-bg-subtle hover:border-border-strong",
            )}
          >
            {/*
              * The preview comes from the local File.
              *
              * transfer-proofs is write-only for the uploader — admins are the
              * only ones who may read it — so there is nothing to fetch back.
              * Showing the file in hand is also the more useful check: is this
              * the right screenshot, and is it legible?
              */}
            {preview ? (
              <img
                src={preview}
                alt="The receipt you selected"
                className="max-h-48 rounded-md object-contain ring-1 ring-border"
              />
            ) : (
              <span
                className={cn(
                  "flex size-11 items-center justify-center rounded-full",
                  file ? "bg-success text-success-fg" : "bg-bg-muted text-fg-muted",
                )}
              >
                {file ? <Building2 className="size-5" aria-hidden /> : <Upload className="size-5" aria-hidden />}
              </span>
            )}

            <span className="text-body font-medium text-fg">
              {file ? file.name : "Choose your receipt"}
            </span>
            <span className="text-body-sm text-fg-muted">
              {file ? "Tap to choose a different one" : "JPEG, PNG, WebP or PDF, up to 10MB"}
            </span>
          </button>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Name on the sending account"
              htmlFor="senderName"
              hint="Only needed if it differs from your own name."
            >
              <Input
                id="senderName"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder="e.g. Adaeze Okonkwo"
              />
            </Field>
            <Field
              label="Your bank's reference"
              htmlFor="reference"
              hint="The transaction ID on your receipt, if it shows one."
            >
              <Input
                id="reference"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </Field>
          </div>

          <Field label="Anything we should know?" htmlFor="note">
            <Textarea
              id="note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional"
            />
          </Field>

          {error && (
            <p role="alert" className="text-body-sm text-danger-fg">
              {error}
            </p>
          )}

          <Alert tone="warning" icon={Info} title="This does not confirm your booking yet">
            We confirm only after a person has matched your transfer to our bank statement. Your
            dates stay held in the meantime.
          </Alert>

          <Button type="submit" block size="lg" loading={busy} loadingText="Sending…">
            I&apos;ve sent the transfer
          </Button>
        </div>
      </Card>
    </form>
  );
}

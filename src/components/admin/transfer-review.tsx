"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, Check, ExternalLink, X } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/form";
import { formatMoney, formatRelativeTime } from "@/lib/format";
import { decideTransferClaimAction } from "@/server/actions/transfer";
import type { TransferClaim } from "@/server/queries/transfers";
import { cn } from "@/lib/utils";

/**
 * One claim, with everything needed to decide it.
 *
 * The job is matching a receipt to a line on a bank statement, so the three
 * things that make that possible are the ones given room: the amount, the
 * reference the guest used, and the receipt itself.
 *
 * Approving settles real money — it confirms the booking, writes the ledger
 * and makes the host payout eligible — so the amount comparison is shown
 * rather than left for the reviewer to work out.
 */
export function TransferReviewCard({
  claim,
  proofUrl,
}: {
  claim: TransferClaim;
  /**
   * A short-lived signed URL, or null.
   *
   * The bucket is private, so there is no permanent link; the server mints
   * one valid for five minutes. Null means it could not be signed, which is
   * worth saying plainly rather than rendering a broken image.
   */
  proofUrl: string | null;
}) {
  const router = useRouter();
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState<"approve" | "reject" | null>(null);

  const decided = claim.status !== "pending";

  /**
   * Does the claimed amount match what is owed?
   *
   * A mismatch is not automatically a rejection — guests underpay by a bank
   * charge, or round — but it is the single thing most worth noticing before
   * confirming, so it is stated rather than left to be spotted.
   */
  const matches = claim.claimedAmountMinor === claim.bookingTotalMinor;

  async function decide(approve: boolean) {
    setBusy(approve ? "approve" : "reject");

    const res = await decideTransferClaimAction({
      claimId: claim.id,
      approve,
      note: note.trim() || undefined,
    });

    setBusy(null);

    if (!res.ok) {
      toast.error(res.error);
      return;
    }

    toast.success(
      res.status === "verified"
        ? `${claim.bookingRef} confirmed and paid`
        : `${claim.bookingRef} returned to the guest`,
      {
        description:
          res.status === "verified"
            ? "The host payout is now eligible under the usual rules."
            : "They can upload a clearer receipt — the booking is not cancelled.",
      },
    );
    router.refresh();
  }

  return (
    <Card className={cn(decided && "opacity-70")}>
      <div className="grid gap-5 p-5 lg:grid-cols-[1fr_280px]">
        {/* ------------------------------------------------------- details */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-mono text-body font-semibold text-fg">{claim.bookingRef}</p>
              <p className="text-body-sm text-fg-muted">
                {claim.propertyTitle} · {claim.guestName}
              </p>
            </div>
            <Badge
              tone={
                claim.status === "pending"
                  ? "warning"
                  : claim.status === "verified"
                    ? "success"
                    : "danger"
              }
              size="sm"
            >
              {claim.status === "pending"
                ? "Awaiting review"
                : claim.status === "verified"
                  ? "Verified"
                  : "Rejected"}
            </Badge>
          </div>

          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <div>
              <dt className="text-overline text-fg-subtle">Booking total</dt>
              <dd className="text-body font-semibold text-fg tnum">
                {formatMoney(claim.bookingTotalMinor, claim.currency)}
              </dd>
            </div>
            <div>
              <dt className="text-overline text-fg-subtle">Guest says they sent</dt>
              <dd
                className={cn(
                  "text-body font-semibold tnum",
                  matches ? "text-fg" : "text-warning-fg",
                )}
              >
                {formatMoney(claim.claimedAmountMinor, claim.currency)}
              </dd>
            </div>
            <div>
              <dt className="text-overline text-fg-subtle">Their bank reference</dt>
              <dd className="text-body text-fg">{claim.bankReference ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-overline text-fg-subtle">Name on the account</dt>
              <dd className="text-body text-fg">{claim.senderName ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-overline text-fg-subtle">Uploaded</dt>
              <dd className="text-body text-fg">{formatRelativeTime(claim.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-overline text-fg-subtle">Booking status</dt>
              <dd className="text-body text-fg">
                {claim.bookingStatus} · {claim.paymentStatus.replace(/_/g, " ")}
              </dd>
            </div>
          </dl>

          {claim.note && (
            <p className="rounded-lg bg-bg-subtle p-3 text-body-sm text-fg-muted">
              “{claim.note}”
            </p>
          )}

          {!matches && !decided && (
            <Alert tone="warning" icon={AlertTriangle} title="The amounts do not match">
              They say they sent {formatMoney(claim.claimedAmountMinor, claim.currency)} against a
              total of {formatMoney(claim.bookingTotalMinor, claim.currency)}. Approving still
              settles the FULL booking total — check the statement before you do.
            </Alert>
          )}

          {decided && claim.reviewNote && (
            <p className="text-body-sm text-fg-muted">
              Note: {claim.reviewNote}
            </p>
          )}

          {!decided && (
            <div className="space-y-3">
              <Textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional note — what you matched it against, or why you are rejecting it"
                aria-label="Review note"
              />
              <div className="flex flex-wrap gap-3">
                <Button
                  leadingIcon={<Check aria-hidden />}
                  loading={busy === "approve"}
                  loadingText="Confirming…"
                  disabled={busy !== null}
                  onClick={() => decide(true)}
                >
                  Money received — confirm
                </Button>
                <Button
                  variant="secondary"
                  className="text-danger-fg"
                  leadingIcon={<X aria-hidden />}
                  loading={busy === "reject"}
                  loadingText="Rejecting…"
                  disabled={busy !== null}
                  onClick={() => decide(false)}
                >
                  Not received
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* --------------------------------------------------------- proof */}
        <div className="space-y-2">
          <p className="text-overline text-fg-subtle">Receipt</p>
          {proofUrl ? (
            <>
              {/*
                * Shown inline, and openable full size.
                *
                * A bank receipt is often a tall screenshot where the amount is
                * small, so the reviewer needs the real thing — not only a
                * thumbnail. The link expires with the signed URL.
                */}
              <a
                href={proofUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block overflow-hidden rounded-lg border border-border"
              >
                <img
                  src={proofUrl}
                  alt={`Receipt uploaded for ${claim.bookingRef}`}
                  className="max-h-72 w-full bg-bg-muted object-contain"
                />
              </a>
              <a
                href={proofUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-body-sm text-brand underline underline-offset-4"
              >
                Open full size
                <ExternalLink className="size-3.5" aria-hidden />
              </a>
              <p className="text-caption text-fg-subtle">
                This link expires in a few minutes — it carries the guest&apos;s bank details.
              </p>
            </>
          ) : (
            <p className="rounded-lg border border-dashed border-border p-4 text-body-sm text-fg-muted">
              The receipt could not be loaded. It may be a PDF — open the booking in Storage to
              view it.
            </p>
          )}

          <Button variant="ghost" size="sm" asChild>
            <Link href={`/admin/bookings?ref=${claim.bookingRef}`}>Open the booking</Link>
          </Button>
        </div>
      </div>
    </Card>
  );
}

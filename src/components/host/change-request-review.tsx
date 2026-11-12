"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, X } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/form";
import { formatDate, formatMoney, formatRelativeTime } from "@/lib/format";
import { decideBookingChangeAction } from "@/server/actions/change-request";
import type { ChangeRequest } from "@/server/queries/change-requests";
import { cn } from "@/lib/utils";

/**
 * A guest's request to change their dates, and the decision.
 *
 * The host had nowhere to make this decision at all —
 * `decideBookingChangeAction` existed and nothing called it, so a guest was
 * told "the host has been notified" and the host was shown no such thing.
 *
 * Built around the comparison, because that is the whole decision: what was
 * booked, what is being asked for, and what it does to the money. A host
 * approving this is agreeing to different dates AND a different payout, and
 * both belong on screen before they click.
 */
export function ChangeRequestReview({ request }: { request: ChangeRequest }) {
  const router = useRouter();
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState<"approve" | "decline" | null>(null);

  const decided = request.status !== "pending";
  const costsMore = request.deltaMinor > 0;
  const costsLess = request.deltaMinor < 0;

  async function decide(approve: boolean) {
    setBusy(approve ? "approve" : "decline");

    // Positional arguments — see the signature in server/actions/change-request.
    const res = await decideBookingChangeAction(request.id, approve, note.trim() || undefined);

    setBusy(null);

    if (!res.ok) {
      toast.error(res.error);
      return;
    }

    toast.success(
      approve ? "Dates changed" : "Request declined",
      {
        description: approve
          ? `${request.bookingRef} now runs ${formatDate(request.checkIn, "en-GB")} – ${formatDate(request.checkOut, "en-GB")}.`
          : "The guest keeps their original booking and has been told.",
      },
    );
    router.refresh();
  }

  return (
    <Card className={cn(decided && "opacity-70")}>
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-body font-semibold text-fg">{request.bookingRef}</p>
            <p className="text-body-sm text-fg-muted">
              {request.propertyTitle} · {request.guestName} · asked{" "}
              {formatRelativeTime(request.createdAt)}
            </p>
          </div>
          <Badge
            tone={
              request.status === "pending"
                ? "warning"
                : request.status === "accepted"
                  ? "success"
                  : "danger"
            }
            size="sm"
          >
            {request.status === "pending"
              ? "Awaiting your answer"
              : request.status === "accepted"
                ? "Approved"
                : "Declined"}
          </Badge>
        </div>

        {/*
          * The comparison, side by side.
          *
          * A host should not have to hold two date ranges in their head and
          * work out the difference. Current on the left, requested on the
          * right, with the arrow doing the explaining.
          */}
        <div className="grid items-center gap-3 rounded-lg border border-border p-4 sm:grid-cols-[1fr_auto_1fr]">
          <div>
            <p className="text-overline text-fg-subtle">Booked</p>
            <p className="mt-0.5 text-body text-fg">
              {formatDate(request.currentCheckIn, "en-GB")} –{" "}
              {formatDate(request.currentCheckOut, "en-GB")}
            </p>
            <p className="text-body-sm text-fg-muted tnum">
              {formatMoney(request.currentTotalMinor, request.currency)}
            </p>
          </div>

          <ArrowRight className="hidden size-4 text-fg-subtle sm:block" aria-hidden />

          <div>
            <p className="text-overline text-fg-subtle">Requested</p>
            <p className="mt-0.5 text-body font-medium text-fg">
              {formatDate(request.checkIn, "en-GB")} – {formatDate(request.checkOut, "en-GB")}
            </p>
            <p className="text-body-sm text-fg-muted tnum">
              {formatMoney(request.quotedTotalMinor, request.currency)}
              {costsMore && (
                <span className="ml-1.5 font-medium text-success-fg">
                  +{formatMoney(request.deltaMinor, request.currency)}
                </span>
              )}
              {costsLess && (
                <span className="ml-1.5 font-medium text-warning-fg">
                  −{formatMoney(Math.abs(request.deltaMinor), request.currency)}
                </span>
              )}
            </p>
          </div>
        </div>

        {request.message && (
          <p className="rounded-lg bg-bg-subtle p-3 text-body-sm text-fg-muted">
            “{request.message}”
          </p>
        )}

        {!decided && costsLess && (
          <Alert tone="warning" title="This pays you less">
            The new dates are cheaper, so approving reduces your payout by{" "}
            {formatMoney(Math.abs(request.deltaMinor), request.currency)}. The difference is
            refunded to the guest.
          </Alert>
        )}

        {decided && request.decisionNote && (
          <p className="text-body-sm text-fg-muted">Your note: {request.decisionNote}</p>
        )}

        {!decided && (
          <div className="space-y-3">
            <Textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note to the guest"
              aria-label="Note to the guest"
            />
            <div className="flex flex-wrap gap-3">
              <Button
                leadingIcon={<Check aria-hidden />}
                loading={busy === "approve"}
                loadingText="Approving…"
                disabled={busy !== null}
                onClick={() => decide(true)}
              >
                Approve the new dates
              </Button>
              <Button
                variant="secondary"
                className="text-danger-fg"
                leadingIcon={<X aria-hidden />}
                loading={busy === "decline"}
                loadingText="Declining…"
                disabled={busy !== null}
                onClick={() => decide(false)}
              >
                Decline
              </Button>
            </div>
            <p className="text-body-sm text-fg-subtle">
              Declining keeps the original booking exactly as it is — it does not cancel anything.
            </p>
          </div>
        )}
      </div>
    </Card>
  );
}

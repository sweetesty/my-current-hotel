"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, MessageSquareWarning, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { moderateListingAction } from "@/server/actions/moderation";

/**
 * Approve, request changes, or reject.
 *
 * The three buttons this replaces had no onClick at all, so a listing
 * submitted for review could never leave the queue and a host waiting to go
 * live waited indefinitely.
 *
 * The two negative decisions require a NOTE before they will send. A host
 * told "changes requested" with no indication of what to change has to guess,
 * resubmit, and wait again — and each round trip is days. The positive
 * decision needs no explanation.
 */
export function ModerationDecision({
  propertyId,
  status,
}: {
  propertyId: string;
  status: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [asking, setAsking] = React.useState<null | "changes" | "reject">(null);
  const [note, setNote] = React.useState("");

  function decide(decision: "publish" | "changes" | "reject") {
    if (decision !== "publish" && !note.trim()) {
      toast.error("Say what needs to change — the host cannot act on a bare refusal.");
      return;
    }

    startTransition(async () => {
      const result = await moderateListingAction({ propertyId, decision, note });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setAsking(null);
      setNote("");
      toast.success(
        result.status === "published"
          ? "Published. It is live and the host has been told."
          : result.status === "changes_requested"
            ? "Changes requested. The host has your note."
            : "Rejected, and the host has been told why.",
      );
      router.refresh();
    });
  }

  // Nothing to decide once it is live or archived.
  if (status === "published" || status === "archived") {
    return (
      <p className="text-body-sm text-fg-muted">
        {status === "published" ? "Live — nothing to decide." : "Archived."}
      </p>
    );
  }

  if (asking) {
    return (
      <div className="w-full space-y-3">
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          placeholder={
            asking === "changes"
              ? "What needs fixing? Be specific — photos too dark, address incomplete…"
              : "Why is this listing not acceptable?"
          }
          aria-label="Note to the host"
        />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={pending} onClick={() => decide(asking)}>
            {pending
              ? "Sending…"
              : asking === "changes"
                ? "Send change request"
                : "Reject this listing"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(null)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() => setAsking("changes")}
        leadingIcon={<MessageSquareWarning aria-hidden />}
      >
        Request changes
      </Button>
      <Button
        variant="secondary"
        size="sm"
        className="text-danger-fg"
        disabled={pending}
        onClick={() => setAsking("reject")}
        leadingIcon={<X aria-hidden />}
      >
        Reject
      </Button>
      <Button
        size="sm"
        disabled={pending}
        onClick={() => decide("publish")}
        leadingIcon={<Check aria-hidden />}
      >
        {pending ? "Publishing…" : "Approve and publish"}
      </Button>
    </div>
  );
}

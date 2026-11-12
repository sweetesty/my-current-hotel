"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Ban, BadgeCheck, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { setAccountStatusAction, setIdentityStatusAction } from "@/server/actions/admin-users";

/**
 * Suspend, reinstate, verify, reject.
 *
 * Shared by the user list, the user detail page and the verification queue,
 * which between them had six decorative buttons. One component so a decision
 * means the same thing wherever it is taken.
 *
 * Suspending and rejecting ask for a reason first. Both are told to the
 * person they happen to, and "your account has been suspended" with no
 * explanation is how somebody legitimate concludes the site is broken rather
 * than that they should get in touch.
 */

export function AccountStatusButton({
  userId,
  status,
  size = "sm",
}: {
  userId: string;
  status: string;
  size?: "sm" | "md";
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [asking, setAsking] = React.useState(false);
  const [reason, setReason] = React.useState("");

  const suspended = status === "suspended";

  function apply(next: "active" | "suspended") {
    startTransition(async () => {
      const result = await setAccountStatusAction({ userId, status: next, reason });

      if (!result.ok) {
        toast.error(result.error, { duration: 7000 });
        return;
      }

      setAsking(false);
      setReason("");
      toast.success(next === "suspended" ? "Account suspended." : "Account reinstated.");
      router.refresh();
    });
  }

  if (asking) {
    return (
      <div className="w-full space-y-2">
        <Textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          placeholder="Why is this account being suspended? The person is told."
          aria-label="Reason for suspension"
        />
        <div className="flex gap-2">
          <Button
            size="sm"
            className="text-danger-fg"
            variant="secondary"
            disabled={pending || !reason.trim()}
            onClick={() => apply("suspended")}
          >
            {pending ? "Suspending…" : "Confirm suspension"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return suspended ? (
    <Button
      size={size}
      variant="secondary"
      disabled={pending}
      onClick={() => apply("active")}
      leadingIcon={<RotateCcw aria-hidden />}
    >
      {pending ? "Reinstating…" : "Reinstate"}
    </Button>
  ) : (
    <Button
      size={size}
      variant="secondary"
      className="text-danger-fg"
      disabled={pending}
      onClick={() => setAsking(true)}
      leadingIcon={<Ban aria-hidden />}
    >
      Suspend
    </Button>
  );
}

export function IdentityDecision({ userId }: { userId: string }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [asking, setAsking] = React.useState(false);
  const [reason, setReason] = React.useState("");

  function decide(status: "verified" | "rejected") {
    if (status === "rejected" && !reason.trim()) {
      toast.error("Say what was wrong with the document — they have to fix it.");
      return;
    }

    startTransition(async () => {
      const result = await setIdentityStatusAction({ userId, status, reason });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setAsking(false);
      setReason("");
      toast.success(status === "verified" ? "Identity verified." : "Rejected, and they were told why.");
      router.refresh();
    });
  }

  if (asking) {
    return (
      <div className="w-full space-y-2">
        <Textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          placeholder="What was wrong with the document?"
          aria-label="Reason for rejection"
        />
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => decide("rejected")}>
            {pending ? "Sending…" : "Confirm rejection"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        disabled={pending}
        onClick={() => decide("verified")}
        leadingIcon={<BadgeCheck aria-hidden />}
      >
        {pending ? "Approving…" : "Approve"}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        className="text-danger-fg"
        disabled={pending}
        onClick={() => setAsking(true)}
        leadingIcon={<X aria-hidden />}
      >
        Reject
      </Button>
    </div>
  );
}

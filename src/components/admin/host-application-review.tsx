"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { decideHostApplicationAction } from "@/server/actions/host-application";

/**
 * Approve or refuse one application.
 *
 * Approving grants the host role in the same transaction as the decision, so
 * there is no window where somebody has been approved and still cannot host.
 * Refusing requires a reason because the applicant is told it and may apply
 * again — "no" with no explanation produces the identical application a week
 * later.
 */
export function HostApplicationReview({
  applicationId,
  name,
}: {
  applicationId: string;
  name: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [refusing, setRefusing] = React.useState(false);
  const [note, setNote] = React.useState("");

  function decide(approve: boolean) {
    startTransition(async () => {
      const result = await decideHostApplicationAction({ applicationId, approve, note });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setRefusing(false);
      setNote("");
      toast.success(approve ? `${name} can now host.` : "Application refused, and they were told why.");
      router.refresh();
    });
  }

  if (refusing) {
    return (
      <div className="space-y-2">
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          placeholder="Why not? They see this, and can apply again once it is addressed."
          aria-label="Reason for refusing"
        />
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            className="text-danger-fg"
            disabled={pending || !note.trim()}
            onClick={() => decide(false)}
          >
            {pending ? "Sending…" : "Refuse this application"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setRefusing(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={pending} onClick={() => decide(true)} leadingIcon={<Check aria-hidden />}>
        {pending ? "Approving…" : "Approve as host"}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        className="text-danger-fg"
        disabled={pending}
        onClick={() => setRefusing(true)}
        leadingIcon={<X aria-hidden />}
      >
        Refuse
      </Button>
    </div>
  );
}

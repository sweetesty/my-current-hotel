"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { decideBookingRequestAction } from "@/server/actions/booking-request";

/**
 * Accept or decline a request to book.
 *
 * The two buttons this replaces were decorative — no handler, no action, no
 * database function behind them. A host looking at a request had no way to
 * answer it, and the "respond by" line underneath quoted a hardcoded date.
 *
 * Declining asks for confirmation; accepting does not. The asymmetry is
 * deliberate: accepting opens a payment window the guest can simply let
 * lapse, while declining releases somebody's dates irreversibly and tells
 * them their trip is off.
 */
export function RequestDecision({
  bookingRef,
  bookingId,
  respondBy,
}: {
  bookingRef: string;
  bookingId: string;
  /** The real deadline from the booking, or null if it has none. */
  respondBy: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [confirmingDecline, setConfirmingDecline] = React.useState(false);

  function decide(accept: boolean) {
    startTransition(async () => {
      const result = await decideBookingRequestAction({ bookingRef, accept });

      if (result.ok) {
        toast.success(result.message);
        router.refresh();
      } else {
        toast.error(result.error);
      }
      setConfirmingDecline(false);
    });
  }

  /** "in 7 hours", "tomorrow" — or nothing if there is no deadline. */
  const deadline = React.useMemo(() => {
    if (!respondBy) return null;

    const ms = new Date(respondBy).getTime() - Date.now();
    if (Number.isNaN(ms)) return null;
    if (ms <= 0) return "This request has run out of time.";

    const hours = Math.round(ms / 3_600_000);
    if (hours < 1) return "Respond within the hour or it expires automatically.";
    if (hours < 24) return `Respond within ${hours} hour${hours === 1 ? "" : "s"} or it expires automatically.`;

    const days = Math.round(hours / 24);
    return `Respond within ${days} day${days === 1 ? "" : "s"} or it expires automatically.`;
  }, [respondBy]);

  return (
    <div className="mt-4 flex flex-wrap gap-2">
      {confirmingDecline ? (
        <>
          <p className="w-full text-body-sm text-fg">
            Decline this request? The dates go back on sale and the guest is told their trip is not
            happening.
          </p>
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => decide(false)}>
            {pending ? "Declining…" : "Yes, decline it"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => setConfirmingDecline(false)}
          >
            Keep it
          </Button>
        </>
      ) : (
        <>
          <Button size="sm" disabled={pending} onClick={() => decide(true)}>
            {pending ? "Accepting…" : "Accept request"}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() => setConfirmingDecline(true)}
          >
            Decline
          </Button>
          <Button size="sm" variant="ghost" asChild>
            <Link href={`/host/inbox?booking=${bookingId}`}>Ask a question</Link>
          </Button>

          <p className="flex w-full items-center gap-1.5 text-body-sm text-warning-fg">
            <Clock className="size-3.5" aria-hidden />
            {deadline ?? "Accepting holds the dates until the guest pays — they are not charged yet."}
          </p>

          {/*
            * Said plainly, because it is the question a host actually has.
            *
            * "Accept" sounds final, and a host who thinks accepting means
            * money has changed hands will treat a lapsed payment window as a
            * cancellation rather than a request that simply went nowhere.
            */}
          <p className="w-full text-body-sm text-fg-subtle">
            Accepting does not charge the guest. They get 24 hours to pay, and the dates stay held
            for them until then.
          </p>
        </>
      )}
    </div>
  );
}

"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { formatMoney, type CurrencyCode } from "@/lib/format";
import { resolveDisputeAction } from "@/server/actions/disputes";

/**
 * Deciding a dispute.
 *
 * "Award to guest", "Award to host" and "Split" had no handlers on the one
 * screen where a disagreement about money is settled.
 *
 * Every outcome asks for a note before it will send, including the one in the
 * host's favour. A ruling is told to both parties, and a decision about
 * someone's money with no stated reason is the kind they escalate to their
 * bank instead of accepting.
 */
export function DisputeDecision({
  disputeId,
  claimMinor,
  currency,
}: {
  disputeId: string;
  claimMinor: number;
  currency: CurrencyCode;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [outcome, setOutcome] = React.useState<null | "guest" | "host" | "split">(null);
  const [note, setNote] = React.useState("");
  const [amount, setAmount] = React.useState("");

  function submit() {
    if (!outcome) return;

    if (!note.trim()) {
      toast.error("Give a reason — both sides are told what you decided and why.");
      return;
    }

    /**
     * A split without an amount is not a decision.
     *
     * Defaulting it to half would be the component inventing a ruling nobody
     * made, which is worse than refusing to send.
     */
    const amountMinor =
      outcome === "split" ? Math.round(Number(amount) * 100) : undefined;

    if (outcome === "split" && (!amountMinor || amountMinor <= 0)) {
      toast.error("Say how much goes back to the guest.");
      return;
    }

    if (amountMinor && amountMinor > claimMinor) {
      toast.error(`That is more than the ${formatMoney(claimMinor, currency)} claimed.`);
      return;
    }

    startTransition(async () => {
      const result = await resolveDisputeAction({
        disputeId,
        outcome,
        amountMinor,
        note,
      });

      if (!result.ok) {
        toast.error(result.error, { duration: 8000 });
        return;
      }

      setOutcome(null);
      setNote("");
      setAmount("");
      toast.success("Dispute resolved. Both parties have been told.");
      router.refresh();
    });
  }

  if (!outcome) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setOutcome("guest")}>
          Award to guest
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setOutcome("host")}>
          Award to host
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setOutcome("split")}>
          Split
        </Button>
      </div>
    );
  }

  return (
    <div className="w-full space-y-3 rounded-lg border border-border p-3">
      <p className="text-body-sm text-fg">
        {outcome === "guest" && (
          <>
            Refunding the full claim of <strong>{formatMoney(claimMinor, currency)}</strong> to the
            guest.
          </>
        )}
        {outcome === "host" && (
          <>
            No refund. The money stays apportioned to the host and the payout releases on its
            normal schedule.
          </>
        )}
        {outcome === "split" && <>Refunding part of the claim to the guest.</>}
      </p>

      {outcome === "split" && (
        <Field label={`Amount back to the guest (${currency})`} htmlFor="amount" required>
          <Input
            type="number"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={String(claimMinor / 100)}
          />
        </Field>
      )}

      <Textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        placeholder="What did you decide, and on what basis? Both parties see this."
        aria-label="Resolution note"
      />

      <div className="flex gap-2">
        <Button size="sm" disabled={pending} onClick={submit}>
          {pending ? "Resolving…" : "Confirm decision"}
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setOutcome(null)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

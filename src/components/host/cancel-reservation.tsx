"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, RadioCard, RadioGroup, Textarea } from "@/components/ui/form";
import { formatMoney } from "@/lib/format";
import { cancelBookingAction } from "@/server/actions/cancellation";

/**
 * The cancellation form itself.
 *
 * Split out as a client component so the page around it stays a Server
 * Component — the consequences panel above it is static text and has no reason
 * to ship as JavaScript.
 */

const REASONS = [
  {
    value: "unavailable",
    label: "The property is unavailable",
    description: "Double-booked, maintenance, or a calendar I did not keep current. Fee applies.",
    waivesFee: false,
  },
  {
    value: "guest_request",
    label: "The guest asked me to cancel",
    description: "They could not cancel themselves. We check the message thread. No fee if confirmed.",
    waivesFee: true,
  },
  {
    value: "damage",
    label: "Damage making it uninhabitable",
    description: "Flood, fire, structural. Evidence required. No fee.",
    waivesFee: true,
  },
  {
    value: "emergency",
    label: "Serious illness or family emergency",
    description: "Evidence required, handled confidentially. No fee.",
    waivesFee: true,
  },
  {
    value: "restriction",
    label: "A government restriction",
    description: "A legal order preventing the stay. No fee.",
    waivesFee: true,
  },
] as const;

const Schema = z.object({
  reason: z.string().min(1, "Choose a reason"),
  detail: z
    .string()
    .trim()
    .min(30, "Give at least a sentence or two — this is shown to the guest and to our team"),
  confirm: z.literal("CANCEL", { message: "Type CANCEL to confirm" }),
});

export function HostCancelForm({ bookingRef }: { bookingRef: string }) {
  const router = useRouter();
  const [reason, setReason] = React.useState("");
  const [detail, setDetail] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [submitting, setSubmitting] = React.useState(false);

  const chosen = REASONS.find((r) => r.value === reason);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Schema.safeParse({ reason, detail, confirm });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setSubmitting(true);

    // Cancellation, the refund and the calendar release happen in one
    // transaction server-side — a booking that is cancelled but still blocking
    // dates is a support ticket.
    const result = await cancelBookingAction({
      bookingRef,
      reason: [parsed.data.reason, parsed.data.detail].filter(Boolean).join(" — "),
    });

    setSubmitting(false);

    if (!result.ok) {
      toast.error("Not cancelled", { description: result.error });
      return;
    }

    // A host cancellation refunds in full regardless of the policy, so this
    // claim is safe to make — but it is made from the recorded amount rather
    // than asserted, because it is a statement about the guest's money.
    toast.success("Reservation cancelled", {
      description:
        result.refundMinor > 0
          ? `${formatMoney(result.refundMinor, result.currency)} has been refunded to the guest, and they have been notified.`
          : "The guest has been notified.",
    });
    router.push("/host/reservations");
    router.refresh();
  }

  return (
    <Card>
      <CardHeader title="Cancel this reservation" />
      <form onSubmit={submit} className="space-y-5 p-5 pt-0" noValidate>
        <Field label="Why are you cancelling?" htmlFor="reason" required error={errors.reason}>
          <RadioGroup value={reason} onValueChange={setReason}>
            {REASONS.map((r) => (
              <RadioCard
                key={r.value}
                value={r.value}
                label={r.label}
                description={r.description}
              />
            ))}
          </RadioGroup>
        </Field>

        {chosen?.waivesFee && (
          <p className="rounded-lg border border-border bg-bg-subtle p-3 text-body-sm text-fg-muted">
            We will ask for supporting evidence before waiving the fee. Cancelling under a waiver
            reason without evidence is treated as an ordinary cancellation.
          </p>
        )}

        <Field
          label="What happened?"
          htmlFor="detail"
          required
          hint="Shared with the guest and with our team."
          error={errors.detail}
        >
          <Textarea
            id="detail"
            rows={4}
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            placeholder="Be specific. A vague reason slows down any fee waiver."
          />
        </Field>

        <Field
          label="Type CANCEL to confirm"
          htmlFor="confirm"
          required
          hint="A deliberate speed bump. This cannot be undone."
          error={errors.confirm}
        >
          <Input
            id="confirm"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="CANCEL"
            autoComplete="off"
          />
        </Field>

        <div className="flex flex-wrap gap-3">
          <Button
            type="submit"
            variant="secondary"
            className="text-danger-fg"
            loading={submitting}
            loadingText="Cancelling…"
          >
            Cancel reservation {bookingRef}
          </Button>
          <Button type="button" variant="ghost" onClick={() => router.back()}>
            Keep the reservation
          </Button>
        </div>
      </form>
    </Card>
  );
}

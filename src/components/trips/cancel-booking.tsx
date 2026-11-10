"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, CalendarX2, Clock, Info, Wallet } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { RadioCard, RadioGroup, Textarea } from "@/components/ui/form";
import { CANCELLATION_POLICIES } from "@/lib/data/taxonomy";
import type { Booking, Property } from "@/lib/data/types";
import { formatDate, formatDateRange, formatMoney } from "@/lib/format";
import type { RefundPreview } from "@/lib/pricing";
import { cancelBookingAction } from "@/server/actions/cancellation";

const REASONS = [
  { key: "plans_changed", label: "My plans changed", detail: "Dates no longer work, trip postponed or cancelled." },
  { key: "found_alternative", label: "I found somewhere else", detail: "Helps us understand what we're missing." },
  { key: "price", label: "The total was more than I expected", detail: "Tell us which part — it's useful." },
  { key: "host_unresponsive", label: "The host hasn't replied", detail: "We follow this up with the host." },
  { key: "property_concern", label: "I'm concerned about the property", detail: "Flags the listing for review by our team." },
  { key: "other", label: "Something else", detail: "" },
];

export function CancelBooking({
  booking,
  property,
  preview,
}: {
  booking: Booking;
  property: Property;
  preview: RefundPreview;
}) {
  const router = useRouter();
  const [reason, setReason] = React.useState("");
  const [note, setNote] = React.useState("");
  const [confirming, setConfirming] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const policy = CANCELLATION_POLICIES[booking.cancellationTier];
  const fullRefund = preview.refundPct === 100;
  const noRefund = preview.refundPct === 0;

  async function cancel() {
    setSubmitting(true);

    const result = await cancelBookingAction({
      bookingRef: booking.ref,
      reason: [reason, note].filter(Boolean).join(" — ") || undefined,
    });

    if (!result.ok) {
      setSubmitting(false);
      setConfirming(false);
      toast.error("Not cancelled", { description: result.error });
      return;
    }

    /**
     * The refund figure comes from what the server RECORDED, not from the
     * preview this screen was rendered with.
     *
     * They should agree — both run app.refund_for_cancellation — but if they
     * ever diverge, the number a guest is told must be the one in the ledger.
     * Reporting the preview would mean quoting a refund nobody owes.
     */
    toast.success("Booking cancelled", {
      description:
        result.refundMinor > 0
          ? `${formatMoney(result.refundMinor, result.currency || booking.currency)} will be back on your card in 3–5 working days.`
          : "No refund applies under this policy. Nothing further will be charged.",
    });
    router.push("/trips?tab=cancelled");
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        {/* -------------------------------------------------- refund headline */}
        <Card
          className={
            fullRefund
              ? "border-success/30 bg-success-bg"
              : noRefund
                ? "border-danger/30 bg-danger-bg"
                : "border-warning/30 bg-warning-bg"
          }
        >
          <div className="p-5">
            <p
              className={
                fullRefund
                  ? "text-overline text-success-fg"
                  : noRefund
                    ? "text-overline text-danger-fg"
                    : "text-overline text-warning-fg"
              }
            >
              If you cancel now
            </p>
            <p
              className={
                fullRefund
                  ? "mt-1 text-display-2 text-success-fg tnum"
                  : noRefund
                    ? "mt-1 text-display-2 text-danger-fg tnum"
                    : "mt-1 text-display-2 text-warning-fg tnum"
              }
            >
              {formatMoney(preview.refundMinor, booking.currency)}
            </p>
            <p
              className={
                fullRefund
                  ? "mt-1 text-body-lg text-success-fg/85"
                  : noRefund
                    ? "mt-1 text-body-lg text-danger-fg/85"
                    : "mt-1 text-body-lg text-warning-fg/85"
              }
            >
              {preview.label} of {formatMoney(booking.totalMinor, booking.currency)} paid
              {preview.forfeitMinor > 0 && (
                <> · you would not get back {formatMoney(preview.forfeitMinor, booking.currency)}</>
              )}
            </p>
          </div>
        </Card>

        {preview.nextTierAt && (
          <Alert tone="info" icon={Clock} title="This figure has already stepped down">
            A {preview.nextTierAt.refundPct}% refund applied until {preview.nextTierAt.cutoff}. The
            amount above is what the policy gives you today, and it does not improve by waiting.
          </Alert>
        )}

        {!fullRefund && (
          <Alert tone="warning" icon={Info} title="Service fee">
            The platform service fee is only returned on a full refund. The figure above already
            accounts for that.
          </Alert>
        )}

        {/* ------------------------------------------------------- the policy */}
        <Card>
          <CardHeader
            title={`${policy.label} cancellation policy`}
            description="Agreed when you booked. The host cannot change it retroactively."
          />
          <div className="px-5 pb-5">
            <ul className="space-y-2">
              {policy.rules.map((rule) => {
                const isCurrent = rule.refundPct === preview.refundPct;
                return (
                  <li
                    key={rule.cutoffHoursBefore}
                    className={
                      isCurrent
                        ? "flex items-center justify-between gap-4 rounded-md bg-brand-subtle px-3 py-2.5 text-body-sm"
                        : "flex items-center justify-between gap-4 rounded-md bg-bg-subtle px-3 py-2.5 text-body-sm"
                    }
                  >
                    <span className={isCurrent ? "font-semibold text-brand-subtle-fg" : "text-fg-muted"}>
                      {rule.cutoffHoursBefore === 0
                        ? "Less than 24 hours before, or after check-in"
                        : `More than ${Math.round(rule.cutoffHoursBefore / 24) || 1} day${Math.round(rule.cutoffHoursBefore / 24) === 1 ? "" : "s"} before check-in`}
                      {isCurrent && " — applies to you"}
                    </span>
                    <span className={isCurrent ? "font-semibold text-brand-subtle-fg tnum" : "font-medium text-fg tnum"}>
                      {rule.refundPct}%
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </Card>

        {/* --------------------------------------------------------- reason */}
        <Card>
          <CardHeader
            title="Why are you cancelling?"
            description="Optional, but it tells us whether something went wrong that we should fix."
          />
          <div className="space-y-4 px-5 pb-5">
            <RadioGroup value={reason} onValueChange={setReason}>
              {REASONS.map((r) => (
                <RadioCard key={r.key} value={r.key} label={r.label} description={r.detail} />
              ))}
            </RadioGroup>

            {reason && (
              <div>
                <label htmlFor="note" className="mb-1.5 block text-body-sm font-medium text-fg">
                  Anything else? <span className="text-fg-subtle">(optional)</span>
                </label>
                <Textarea
                  id="note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={500}
                  placeholder={
                    reason === "property_concern"
                      ? "Tell us what concerns you — this is reviewed by our trust team, not sent to the host."
                      : "Shared with the host unless it's a safety concern."
                  }
                />
              </div>
            )}
          </div>
        </Card>

        {/* -------------------------------------------------------- actions */}
        {!confirming ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" asChild leadingIcon={<ArrowLeft aria-hidden />}>
              <Link href={`/trips/${booking.ref}`}>Keep my booking</Link>
            </Button>
            <Button variant="danger" onClick={() => setConfirming(true)} leadingIcon={<CalendarX2 aria-hidden />}>
              Continue to cancel
            </Button>
          </div>
        ) : (
          <Card className="border-danger/40">
            <div className="p-5">
              <p className="flex items-start gap-2.5 text-body font-semibold text-danger-fg">
                <AlertTriangle className="mt-0.5 size-4.5 shrink-0" aria-hidden />
                This cannot be undone
              </p>
              <p className="mt-2 text-body text-fg-muted">
                Your dates go back into general availability immediately and may be taken by someone
                else. Rebooking later will be at whatever rate applies then.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button
                  variant="danger"
                  loading={submitting}
                  loadingText="Cancelling…"
                  onClick={cancel}
                >
                  Yes, cancel and refund {formatMoney(preview.refundMinor, booking.currency)}
                </Button>
                <Button variant="ghost" onClick={() => setConfirming(false)} disabled={submitting}>
                  Go back
                </Button>
              </div>
            </div>
          </Card>
        )}
      </div>

      {/* ------------------------------------------------------------- aside */}
      <aside className="space-y-5">
        <Card>
          <CardHeader title="Booking summary" />
          <dl className="space-y-2.5 px-5 pb-5 text-body-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-fg-muted">Reference</dt>
              <dd className="font-medium text-fg tnum">{booking.ref}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-fg-muted">Property</dt>
              <dd className="text-right font-medium text-fg">{property.title}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-fg-muted">Dates</dt>
              <dd className="text-right font-medium text-fg tnum">
                {formatDateRange(booking.checkIn, booking.checkOut, "en-GB")}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-fg-muted">Check-in</dt>
              <dd className="text-right font-medium text-fg">
                {formatDate(booking.checkIn, "en-GB", "long")}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-t border-border-subtle pt-2.5">
              <dt className="text-fg-muted">Total paid</dt>
              <dd className="font-semibold text-fg tnum">
                {formatMoney(booking.totalMinor, booking.currency)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-fg-muted">Refund due</dt>
              <dd className="font-semibold text-success-fg tnum">
                {formatMoney(preview.refundMinor, booking.currency)}
              </dd>
            </div>
          </dl>
        </Card>

        <Alert tone="info" icon={Wallet} title="How the refund reaches you">
          Refunds go back to the original payment method. Cards usually take 3–5 working days; bank
          transfers can take up to 10. You&apos;ll get an email the moment we send it.
        </Alert>

        <Card>
          <CardHeader title="Would changing be better?" />
          <div className="px-5 pb-5">
            <p className="text-body-sm text-fg-muted">
              Moving your dates is often cheaper than cancelling and rebooking, and some hosts will
              waive the difference if you ask.
            </p>
            <div className="mt-3 flex flex-col gap-2">
              <Button variant="secondary" block asChild>
                <Link href={`/trips/${booking.ref}/change`}>Change dates instead</Link>
              </Button>
              <Button variant="ghost" block asChild>
                <Link href={`/messages?booking=${booking.id}`}>Message the host</Link>
              </Button>
            </div>
          </div>
        </Card>
      </aside>
    </div>
  );
}

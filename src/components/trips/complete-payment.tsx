"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Banknote, CreditCard } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { formatMoney, type CurrencyCode } from "@/lib/format";
import { initializePaymentAction } from "@/server/actions/booking";
import { verifyPaymentAction } from "@/server/actions/verify-payment";
import { payWithInline } from "@/lib/paystack-inline";
import { TransferPayment } from "@/components/booking/transfer-payment";
import type { BankDetails } from "@/lib/bank-details";

/**
 * Finish paying for a booking that already exists.
 *
 * Without this, a guest whose payment did not go through had one route back:
 * start a whole new booking. That is worse than it sounds — the original hold
 * still has their dates, so they would be competing with themselves for the
 * same room, and if the hold lapsed first they could lose it to somebody else
 * while re-entering details they had already given.
 *
 * The booking, the price and the hold all still exist. The only thing missing
 * is the payment, so that is the only thing this asks for.
 */
export function CompletePayment({
  bookingRef,
  amountMinor,
  currency,
  bankDetails,
  transferAvailable,
  pendingClaim,
}: {
  bookingRef: string;
  amountMinor: number;
  currency: CurrencyCode;
  bankDetails: BankDetails;
  transferAvailable: boolean;
  /** True when a receipt is already uploaded and waiting on an admin. */
  pendingClaim: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [showTransfer, setShowTransfer] = React.useState(false);

  /**
   * A claim already in the queue gets a status, not another payment button.
   *
   * Offering "pay now" to somebody who has already transferred the money is
   * how a guest ends up paying twice — and the second payment would be a
   * genuine refund case rather than a tidy reversal.
   */
  if (pendingClaim) {
    return (
      <Alert tone="info" icon={Banknote} title="We're checking your transfer">
        Your receipt is with our team. We confirm the booking as soon as it is matched to our bank
        statement — usually within a few hours on a working day. Your dates stay held meanwhile.
      </Alert>
    );
  }

  if (showTransfer) {
    return (
      <TransferPayment
        bookingRef={bookingRef}
        amountMinor={amountMinor}
        currency={currency}
        bankDetails={bankDetails}
      />
    );
  }

  async function payWithPaystack() {
    setBusy(true);
    const res = await initializePaymentAction(bookingRef);

    if (!res.ok) {
      setBusy(false);
      toast.error("We could not start the payment", { description: res.error });
      return;
    }

    // Modal over this page, resuming the transaction the server priced.
    const outcome = await payWithInline(res.accessCode).catch((err) => ({
      kind: "error" as const,
      message: err instanceof Error ? err.message : "Paystack could not be opened",
    }));

    setBusy(false);

    if (outcome.kind === "cancelled") {
      toast.message("Payment cancelled", { description: "Your dates are still held." });
      return;
    }
    if (outcome.kind === "error") {
      toast.error("That payment did not go through", { description: outcome.message });
      return;
    }

    // Finished at Paystack is not the same as confirmed — the processing page
    // verifies server-side before anything is settled.
    router.push(`/bookings/${bookingRef}/processing`);
  }

  return (
    <Card>
      <CardHeader
        title="Finish paying"
        description={`${formatMoney(amountMinor, currency)} is outstanding on this booking.`}
      />
      <div className="space-y-3 px-5 pb-5">
        <Button
          block
          size="lg"
          leadingIcon={<CreditCard aria-hidden />}
          loading={busy}
          loadingText="Opening Paystack…"
          onClick={payWithPaystack}
        >
          Pay with Paystack
        </Button>

        {transferAvailable && (
          <Button
            block
            size="lg"
            variant="secondary"
            leadingIcon={<Banknote aria-hidden />}
            onClick={() => setShowTransfer(true)}
          >
            Pay by bank transfer
          </Button>
        )}

        {/*
          * "Already paid?" is not a formality.
          *
          * A guest can close the tab mid-payment, or a webhook can be delayed
          * or lost — and in local development Paystack cannot reach localhost
          * at all, so it never arrives. Without this the booking sits on
          * Holding with the money already gone and no way for the guest to
          * say so.
          *
          * It asks Paystack server-side rather than taking the guest's word.
          */}
        <Button
          block
          variant="ghost"
          loading={checking}
          loadingText="Checking with Paystack…"
          disabled={busy}
          onClick={async () => {
            setChecking(true);
            const res = await verifyPaymentAction({ bookingRef });
            setChecking(false);

            if (!res.ok) {
              toast.error(res.error);
              return;
            }
            if (res.settled) {
              toast.success("Payment confirmed", { description: res.message });
              router.refresh();
              return;
            }
            toast.message(res.message);
          }}
        >
          I&apos;ve already paid — check again
        </Button>

        <p className="text-center text-body-sm text-fg-subtle">
          Your dates are held until the countdown above runs out.
        </p>
      </div>
    </Card>
  );
}

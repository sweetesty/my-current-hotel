"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { reconcilePaymentAction } from "@/server/actions/reconcile";

/**
 * Settle a stranded payment.
 *
 * Deliberately plain: the decision has already been made by the row above it,
 * which shows what Paystack says against what we recorded. The button only
 * acts — and the action re-verifies with Paystack regardless, so pressing it
 * on a payment that did not actually land does nothing but tell you so.
 */
export function ReconcileButton({
  paymentId,
  disabled,
}: {
  paymentId: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();

  return (
    <Button
      size="sm"
      disabled={disabled || pending}
      onClick={() =>
        startTransition(async () => {
          const result = await reconcilePaymentAction({ paymentId });

          if (result.ok) {
            toast.success(result.message);
            router.refresh();
          } else {
            // Shown in full. An admin acting on money needs the actual reason,
            // not a reassuring summary of it.
            toast.error(result.error);
          }
        })
      }
    >
      {pending ? "Settling…" : "Settle this payment"}
    </Button>
  );
}

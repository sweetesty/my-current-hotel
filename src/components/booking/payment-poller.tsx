"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { verifyPaymentAction } from "@/server/actions/verify-payment";

/**
 * Re-checks the booking until the webhook lands.
 *
 * Paystack redirects the browser the moment the guest finishes paying, but a
 * booking is confirmed only when the signed `charge.success` webhook has been
 * verified server-side. The two race, and the redirect usually wins by a
 * second or so — which is the entire reason this page exists.
 *
 * `router.refresh()` re-runs the SERVER component, which redirects to the
 * confirmation as soon as the booking reads `succeeded`. Nothing here decides
 * anything about the payment; it only asks again.
 */
export function PaymentPoller({
  bookingRef,
  intervalMs = 2500,
  /**
   * Stop after two minutes.
   *
   * A webhook that has not arrived by then is not going to be fixed by
   * asking more often, and a page that polls forever is a tab quietly making
   * requests all afternoon. The page already tells the guest where to go if
   * it takes longer.
   */
  timeoutMs = 120_000,
}: {
  bookingRef: string;
  intervalMs?: number;
  timeoutMs?: number;
}) {
  const router = useRouter();
  const [outcome, setOutcome] = React.useState<{ tone: "info" | "error"; text: string } | null>(
    null,
  );

  React.useEffect(() => {
    const started = Date.now();
    let cancelled = false;

    /**
     * Ask Paystack, then re-read our own record.
     *
     * Refreshing alone only waits for the webhook — which never arrives on a
     * dev machine, because Paystack delivers to a public URL and cannot reach
     * localhost. A guest would sit on this spinner until it gave up.
     *
     * verifyPaymentAction calls Paystack server-side with our secret key and
     * settles through the same function the webhook uses, so whichever lands
     * first wins and the other is a no-op. Nothing the browser says is
     * trusted: it supplies only a booking reference it already owns.
     */
    const tick = async () => {
      if (cancelled) return;

      if (Date.now() - started > timeoutMs) {
        clearInterval(id);
        return;
      }

      /**
       * A failure must SURFACE, not disappear.
       *
       * This swallowed every error with .catch(() => null), so when
       * settlement was refused with "permission denied for function
       * settle_booking_payment" the page simply kept spinning — the guest
       * had paid, we knew it had failed, and the screen said nothing for two
       * minutes. Silence is the worst possible answer on a payment screen.
       */
      const res = await verifyPaymentAction({ bookingRef }).catch(() => null);

      if (!res) {
        if (!cancelled) router.refresh();
        return;
      }

      /**
       * An outcome stops the polling, whichever kind it is.
       *
       * A result of ok:true with settled:false is NOT a failure — it is a
       * definite answer that this booking will not confirm, such as a payment
       * that went through after the hold expired. Treating it as an error
       * would paint a refund notice bright red and alarm somebody who is
       * getting their money back without lifting a finger.
       */
      if (!res.ok) {
        clearInterval(id);
        if (!cancelled) setOutcome({ tone: "error", text: res.error });
        return;
      }

      if (!res.settled) {
        clearInterval(id);
        if (!cancelled) setOutcome({ tone: "info", text: res.message });
        return;
      }

      if (!cancelled) router.refresh();
    };

    void tick();
    const id = setInterval(() => void tick(), intervalMs);

    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [router, bookingRef, intervalMs, timeoutMs]);

  if (!outcome) return null;

  return (
    <p
      role={outcome.tone === "error" ? "alert" : "status"}
      className={
        outcome.tone === "error"
          ? "max-w-md rounded-lg bg-danger-bg px-4 py-3 text-body-sm text-danger-fg"
          : "max-w-md rounded-lg bg-info-bg px-4 py-3 text-body-sm text-info-fg"
      }
    >
      {outcome.text}
    </p>
  );
}

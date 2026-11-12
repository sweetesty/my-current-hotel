import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { AlertTriangle, Clock } from "lucide-react";

import { PaymentPoller } from "@/components/booking/payment-poller";
import { SiteHeader } from "@/components/layout/site-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { getBookingByRef } from "@/server/queries/bookings";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Confirming your payment",
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ ref: string }> };

/**
 * Where Paystack sends the guest back to.
 *
 * This route did not exist. Paystack's callback pointed at it, so a guest who
 * paid successfully was returned to a 404 — holding a real charge, with no
 * confirmation and no way forward. The payment itself was fine; there was
 * simply nothing here to land on.
 *
 * WHAT THIS PAGE IS AND IS NOT
 *
 * It is a waiting room, not a confirmation. Paystack redirects the BROWSER as
 * soon as the guest finishes, but a booking is only confirmed when the signed
 * `charge.success` webhook is verified server-side — a browser arriving here
 * proves nothing, and a `?reference=` in the URL is attacker-controllable
 * text. So the page reads the booking's own payment status and waits for the
 * webhook to land, usually within a second or two.
 */
export default async function PaymentProcessingPage({ params }: Props) {
  const { ref } = await params;

  const [booking, user] = await Promise.all([getBookingByRef(ref), requireMyProfile()]);
  if (!booking || booking.guestId !== user.id) notFound();

  /**
   * Already settled — go straight to the confirmation.
   *
   * The webhook usually beats the redirect, so most guests never see the
   * waiting state at all.
   */
  if (booking.paymentStatus === "succeeded") {
    redirect(`/bookings/${booking.ref}/confirmation`);
  }

  /**
   * A failed payment is a dead end unless there is a way back.
   *
   * The dates are still held, so the useful thing is to send them to the trip
   * page where they can pay again — not to leave them on a spinner that will
   * never resolve.
   */
  const failed = ["failed", "disputed"].includes(booking.paymentStatus);

  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-[640px] px-4 py-16 sm:px-6">
        <Card>
          {failed ? (
            <div className="flex flex-col items-center gap-4 px-6 py-12 text-center">
              <AlertTriangle className="size-10 text-danger" aria-hidden />
              <h1 className="text-h2">That payment did not go through</h1>
              <p className="max-w-md text-body text-fg-muted">
                Nothing has been taken. Your dates are still held, so you can try again — by card
                or by bank transfer — from your trip.
              </p>
              <Button asChild>
                <Link href={`/trips/${booking.ref}`}>Try paying again</Link>
              </Button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 px-6 py-12 text-center">
              <span
                className="size-10 animate-spin rounded-full border-2 border-border border-t-brand"
                aria-hidden
              />
              <h1 className="text-h2">Confirming your payment</h1>
              <p className="max-w-md text-body text-fg-muted">
                Don&apos;t close this page. We confirm a booking only once the payment is verified
                on our side — never from the browser — so this takes a moment longer than the
                payment itself.
              </p>
              <p className="text-body-sm text-fg-subtle">
                Reference <span className="font-mono font-semibold text-fg">{booking.ref}</span>
              </p>

              {/*
                * Re-checks the booking rather than the payment provider.
                *
                * The webhook is the only thing that may mark a booking paid,
                * so this polls OUR record. It refreshes the server component
                * above, which redirects as soon as the status changes.
                */}
              <PaymentPoller bookingRef={booking.ref} />
            </div>
          )}
        </Card>

        {!failed && (
          <Alert tone="info" icon={Clock} className="mt-5">
            Still here after a minute? Your dates are safe. Open{" "}
            <Link href={`/trips/${booking.ref}`} className="underline underline-offset-4">
              your trip
            </Link>{" "}
            — it shows the live status, and lets you pay again if something went wrong.
          </Alert>
        )}
      </main>
    </>
  );
}

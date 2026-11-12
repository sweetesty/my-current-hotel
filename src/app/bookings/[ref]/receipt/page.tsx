import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft, Check, Clock } from "lucide-react";

import { PrintButton } from "@/components/booking/print-button";
import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";
import { getBookingByRef } from "@/server/queries/bookings";
import { requireMyProfile } from "@/server/queries/profiles";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

type Props = { params: Promise<{ ref: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { ref } = await params;
  return { title: `Receipt ${ref}`, robots: { index: false, follow: false } };
}

/**
 * Printable receipt.
 *
 * No dashboard chrome and no site header — this is a document, and a receipt
 * that prints with a navigation sidebar is not one. `print:` utilities drop
 * the remaining interactive elements so the paper copy is just the record.
 *
 * Shows the guest's side only: what they paid and what for. The host payout
 * and the platform's commission are not the guest's business and do not
 * appear.
 */
export default async function ReceiptPage({ params }: Props) {
  const { ref } = await params;

  /**
   * Read through RLS, not from the fixture map.
   *
   * The fixture getBookingByRef returned nothing for a real reference, so
   * /bookings/MCH-VLY-XJ3S/receipt 404'd on a booking that exists — the same
   * cause as the trip page beside it.
   */
  const [booking, user] = await Promise.all([getBookingByRef(ref), requireMyProfile()]);

  // 404 rather than 403 for someone else's booking — see the note on the host
  // reservation page.
  if (!booking || booking.guestId !== user.id) notFound();

  /**
   * No second query for the listing.
   *
   * A receipt needs four labels — the property's title, its city and country,
   * and the room — and the bookings query already carries all of them. It is
   * also the more correct source: a receipt should describe the stay AS
   * BOOKED, and re-reading the listing would quietly restate it if the host
   * has since renamed the room.
   */
  const lines = (booking.breakdown.lines ?? []).filter((l) => l.kind !== "total");

  /**
   * Whether money actually moved — stated plainly, at the top.
   *
   * The document was headed "Receipt" and totalled "Total paid" whatever the
   * payment status, so an expired booking that was never charged produced a
   * receipt for a payment that does not exist. A receipt asserting a payment
   * is the one document that must never be wrong about this.
   */
  const paid = ["succeeded", "partially_refunded"].includes(booking.paymentStatus);
  const refunded = booking.paymentStatus === "refunded";
  const cancelled = booking.status.startsWith("cancelled");

  const docLabel = paid
    ? "Receipt"
    : refunded
      ? "Refunded — receipt"
      : "Booking summary — not a receipt";

  const totalLabel = paid ? "Total paid" : refunded ? "Total refunded" : "Total due";

  /**
   * The document renders light, whatever theme the viewer is using.
   *
   * This is a document, not a screen: it gets printed and saved as a PDF. A
   * dark receipt burns a whole cartridge on a black page, and a PDF of
   * white-on-near-black is not something anybody wants in their records.
   *
   * `force-light` re-declares the light palette on this container (see
   * globals.css); `color-scheme` stops the browser darkening scrollbars and
   * form controls inside it.
   */
  return (
    <main
      id="main"
      className="receipt-document force-light mx-auto max-w-[760px] bg-bg px-4 py-10 text-fg sm:px-6"
      style={{ colorScheme: "light" }}
    >
      <div className="mb-6 flex flex-wrap items-center gap-3 print:hidden">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href={`/trips/${booking.ref}`}>Back to trip</Link>
        </Button>
        {/*
          * A real button, not a hint.
          *
          * This was a line of text telling people to use their browser's own
          * print command, while the trip page beside it offered "Download
          * receipt" that only navigated here. Between them, a guest was told
          * twice that they could save this and given no way to do it.
          */}
        <PrintButton />
      </div>

      <article className="overflow-hidden rounded-xl border border-border bg-surface print:rounded-none print:border-0">
        {/* --------------------------------------------------------- masthead
          * A banded header gives the document a top edge and keeps the brand
          * with the reference, which is the pair somebody quotes on the phone.
          */}
        <header className="border-b border-border bg-bg-subtle px-8 py-6 print:bg-transparent">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div>
              <Logo />
              <p className="mt-3 text-overline text-fg-subtle">{docLabel}</p>
              {/*
                * The payment state, said once and said clearly.
                *
                * It used to be a line of small print in the footer, under the
                * total — so the single most important fact about the document
                * was the least prominent thing on it.
                */}
              <p
                className={cn(
                  "mt-1.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-semibold",
                  paid
                    ? "bg-success-bg text-success-fg"
                    : refunded
                      ? "bg-info-bg text-info-fg"
                      : "bg-warning-bg text-warning-fg",
                )}
              >
                {paid ? (
                  <>
                    <Check className="size-3.5" aria-hidden />
                    Paid in full
                  </>
                ) : refunded ? (
                  <>
                    <Check className="size-3.5" aria-hidden />
                    Refunded
                  </>
                ) : (
                  <>
                    <Clock className="size-3.5" aria-hidden />
                    Not paid
                  </>
                )}
              </p>
            </div>

            <dl className="grid gap-x-4 gap-y-1 text-right text-body-sm sm:grid-cols-[auto_auto]">
              <dt className="text-fg-subtle">Reference</dt>
              <dd className="font-mono font-semibold tracking-tight text-fg">{booking.ref}</dd>
              <dt className="text-fg-subtle">Issued</dt>
              <dd className="text-fg tnum">
                {formatDate(booking.confirmedAt ?? booking.createdAt, "en-GB")}
              </dd>
              <dt className="text-fg-subtle">Nights</dt>
              <dd className="text-fg tnum">{booking.nights}</dd>
            </dl>
          </div>
        </header>

        <div className="px-8 py-7">
          {/* ------------------------------------------------------- parties */}
          <section className="grid gap-6 border-b border-border-subtle pb-7 sm:grid-cols-2">
            <div>
              <h2 className="mb-1.5 text-overline text-fg-subtle">Billed to</h2>
              <p className="text-body font-semibold text-fg">{user.displayName}</p>
              <p className="text-body-sm text-fg-muted">{user.email}</p>
            </div>
            <div className="sm:text-right">
              <h2 className="mb-1.5 text-overline text-fg-subtle">Hosted by</h2>
              <p className="text-body font-semibold text-fg">
                {booking.hostGivenName ?? "Your host"}
              </p>
              <p className="text-body-sm text-fg-muted">
                {[booking.propertyCity, booking.propertyCountry].filter(Boolean).join(", ")}
              </p>
            </div>
          </section>

          {/* ---------------------------------------------------------- stay */}
          <section className="border-b border-border-subtle py-7">
            <h2 className="mb-2 text-overline text-fg-subtle">Stay</h2>
            <p className="text-h3 text-fg">{booking.propertyTitle ?? "Your stay"}</p>
            {booking.unitName && (
              <p className="mt-0.5 text-body text-fg-muted">{booking.unitName}</p>
            )}

            {/*
              * Dates as a labelled pair rather than a run-on sentence.
              *
              * Check-in and check-out are the two things a guest scans a
              * receipt for after the amount; they were previously buried in a
              * line of middots alongside the night and guest counts.
              */}
            <dl className="mt-4 grid gap-4 sm:grid-cols-3">
              <div className="rounded-lg border border-border-subtle px-4 py-3">
                <dt className="text-overline text-fg-subtle">Check-in</dt>
                <dd className="mt-0.5 text-body font-medium text-fg">
                  {formatDate(booking.checkIn, "en-GB", "long")}
                </dd>
              </div>
              <div className="rounded-lg border border-border-subtle px-4 py-3">
                <dt className="text-overline text-fg-subtle">Check-out</dt>
                <dd className="mt-0.5 text-body font-medium text-fg">
                  {formatDate(booking.checkOut, "en-GB", "long")}
                </dd>
              </div>
              <div className="rounded-lg border border-border-subtle px-4 py-3">
                <dt className="text-overline text-fg-subtle">Guests</dt>
                <dd className="mt-0.5 text-body font-medium text-fg tnum">
                  {booking.adults + booking.children} guest
                  {booking.adults + booking.children === 1 ? "" : "s"}
                </dd>
              </div>
            </dl>
          </section>

          {/* ------------------------------------------------------- charges */}
          <section className="py-7">
            <h2 className="mb-3 text-overline text-fg-subtle">Charges</h2>
            <table className="w-full text-left">
              <caption className="sr-only">Charge breakdown</caption>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.key} className="align-top">
                    <th scope="row" className="py-2 pr-6 font-normal">
                      <span className="text-body text-fg">{l.label}</span>
                      {l.detail && (
                        <span className="mt-0.5 block text-body-sm text-fg-subtle">{l.detail}</span>
                      )}
                    </th>
                    <td className="whitespace-nowrap py-2 text-right text-body text-fg tnum">
                      {l.kind === "discount" ? "−" : ""}
                      {formatMoney(Math.abs(l.amountMinor), booking.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/*
              * The total gets its own block, not a table row.
              *
              * It was a <tfoot> styled almost identically to the line items
              * above it, so the one figure the document exists to communicate
              * had to be hunted for.
              */}
            <div className="mt-5 flex flex-wrap items-baseline justify-between gap-3 rounded-lg bg-bg-subtle px-5 py-4 print:bg-transparent print:px-0">
              <span className="text-body font-semibold text-fg">{totalLabel}</span>
              <span className="text-h2 font-semibold text-fg tnum">
                {formatMoney(booking.totalMinor, booking.currency)}
              </span>
            </div>

            <p className="mt-2.5 text-body-sm text-fg-subtle">
              {paid
                ? "Taxes and fees are included. Nothing further is owed for this booking."
                : refunded
                  ? "This amount was returned to the original payment method."
                  : "Taxes and fees are included. This booking has not been paid."}
            </p>
          </section>
        </div>

        {/* ----------------------------------------------------------- footer */}
        <footer className="space-y-1 border-t border-border-subtle bg-bg-subtle px-8 py-5 text-body-sm text-fg-subtle print:bg-transparent">
          <p>
            Payment status: {booking.paymentStatus.replace(/_/g, " ")}
            {cancelled && " · booking cancelled"}
          </p>
          <p>
            Issued by My Current Hotel as the merchant of record for this booking.
          </p>
          <p>
            Questions about this charge:{" "}
            <Link href="/help/contact" className="underline underline-offset-4">
              contact support
            </Link>{" "}
            quoting {booking.ref}.
          </p>
        </footer>
      </article>
    </main>
  );
}

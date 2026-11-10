import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft, Printer } from "lucide-react";

import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";
import { getBookingByRef } from "@/lib/data/bookings";
import { propertiesById } from "@/lib/data/properties";
import { currentGuest, usersById } from "@/lib/data/users";
import { formatDate, formatMoney } from "@/lib/format";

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
  const booking = getBookingByRef(ref);
  const user = currentGuest;

  // 404 rather than 403 for someone else's booking — see the note on the host
  // reservation page.
  if (!booking || booking.guestId !== user.id) notFound();

  const property = propertiesById[booking.propertyId];
  const host = usersById[booking.hostId];
  const unit = property?.units.find((u) => u.id === booking.unitId);

  const lines = booking.breakdown.lines.filter((l) => l.kind !== "total");

  return (
    <main id="main" className="mx-auto max-w-[760px] px-4 py-10 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center gap-3 print:hidden">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href={`/trips/${booking.ref}`}>Back to trip</Link>
        </Button>
        {/*
          A plain link to window.print() would need client JS for one button.
          The browser's own print command does the same thing, so this is a
          hint rather than a control that has to ship a bundle.
        */}
        <p className="flex items-center gap-2 text-body-sm text-fg-subtle">
          <Printer className="size-4" aria-hidden />
          Print or save as PDF with your browser&apos;s print command
        </p>
      </div>

      <article className="rounded-xl border border-border bg-surface p-8 print:border-0 print:p-0">
        <header className="mb-8 flex flex-wrap items-start justify-between gap-4 border-b border-border-subtle pb-6">
          <div>
            <Logo />
            <p className="mt-2 text-body-sm text-fg-muted">Receipt</p>
          </div>
          <dl className="text-right text-body-sm">
            <dt className="text-fg-subtle">Reference</dt>
            <dd className="font-mono font-semibold text-fg">{booking.ref}</dd>
            <dt className="mt-2 text-fg-subtle">Issued</dt>
            <dd className="text-fg">{formatDate(booking.confirmedAt ?? booking.createdAt, "en-GB")}</dd>
          </dl>
        </header>

        <section className="mb-8 grid gap-6 sm:grid-cols-2">
          <div>
            <h2 className="mb-1 text-caption uppercase tracking-wide text-fg-subtle">Billed to</h2>
            <p className="text-body font-medium text-fg">{user.displayName}</p>
            <p className="text-body-sm text-fg-muted">{user.email}</p>
          </div>
          <div>
            <h2 className="mb-1 text-caption uppercase tracking-wide text-fg-subtle">Hosted by</h2>
            <p className="text-body font-medium text-fg">{host?.displayName ?? "—"}</p>
            <p className="text-body-sm text-fg-muted">
              {property?.city}, {property?.country}
            </p>
          </div>
        </section>

        <section className="mb-8">
          <h2 className="mb-2 text-caption uppercase tracking-wide text-fg-subtle">Stay</h2>
          <p className="text-body font-medium text-fg">{property?.title}</p>
          {unit && <p className="text-body-sm text-fg-muted">{unit.name}</p>}
          <p className="mt-1 text-body-sm text-fg-muted tnum">
            {formatDate(booking.checkIn, "en-GB", "long")} – {formatDate(booking.checkOut, "en-GB", "long")}
            {" · "}
            {booking.nights} night{booking.nights === 1 ? "" : "s"}
            {" · "}
            {booking.adults + booking.children} guest
            {booking.adults + booking.children === 1 ? "" : "s"}
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-caption uppercase tracking-wide text-fg-subtle">Charges</h2>
          <table className="w-full text-left">
            <caption className="sr-only">Charge breakdown</caption>
            <tbody className="divide-y divide-border-subtle">
              {lines.map((l) => (
                <tr key={l.key}>
                  <th scope="row" className="py-2.5 pr-4 font-normal">
                    <span className="text-body-sm text-fg">{l.label}</span>
                    {l.detail && (
                      <span className="block text-body-sm text-fg-subtle">{l.detail}</span>
                    )}
                  </th>
                  <td className="py-2.5 text-right text-body-sm text-fg tnum">
                    {l.kind === "discount" ? "−" : ""}
                    {formatMoney(Math.abs(l.amountMinor), booking.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border">
                <th scope="row" className="py-3 pr-4 text-left text-body font-semibold text-fg">
                  Total paid
                </th>
                <td className="py-3 text-right text-body font-semibold text-fg tnum">
                  {formatMoney(booking.totalMinor, booking.currency)}
                </td>
              </tr>
            </tfoot>
          </table>
        </section>

        <footer className="mt-8 space-y-1 border-t border-border-subtle pt-6 text-body-sm text-fg-subtle">
          <p>
            Payment status: {booking.paymentStatus.replace(/_/g, " ")}
            {booking.status.startsWith("cancelled") && " · booking cancelled"}
          </p>
          <p>
            This receipt is issued by My Current Hotel as the merchant of record for this booking.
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

"use client";

import Link from "next/link";
import { CalendarSync, CheckCircle2, Clock, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { formatDate, formatMoney, type CurrencyCode } from "@/lib/format";
import type { ChangeRequest } from "@/server/queries/change-requests";

/**
 * Where a guest's date change stands, on their own trip page.
 *
 * Nothing told them. The request form showed a toast — "the host has been
 * notified" — and then the trip page carried on as if nothing had happened:
 * no pending state, no outcome, and no explanation of the money. A guest who
 * closed that tab had no way to find out what had become of their request.
 *
 * The money is the part that most needed saying out loud. A difference shown
 * as "+₦244,200" beside a total reads like a charge that has already
 * happened. It has not: nothing moves until the host accepts, and even then
 * it is collected through the ordinary payment flow rather than taken
 * silently from a card on file.
 */
export function ChangeStatus({
  request,
  currency,
  balanceDueMinor,
}: {
  request: ChangeRequest;
  currency: CurrencyCode;
  /** What is still outstanding — 0 once the guest has paid the difference. */
  balanceDueMinor: number;
}) {
  const costsMore = request.deltaMinor > 0;
  const costsLess = request.deltaMinor < 0;

  const newDates = `${formatDate(request.checkIn, "en-GB", "long")} – ${formatDate(request.checkOut, "en-GB", "long")}`;

  /* ------------------------------------------------------------ pending -- */
  if (request.status === "pending") {
    return (
      <Card>
        <CardHeader
          title="You asked to move these dates"
          description={`Waiting for ${request.guestName ? "the host" : "the host"} to answer.`}
        />
        <div className="space-y-4 px-5 pb-5">
          <div className="rounded-lg border border-border p-4">
            <p className="text-overline text-fg-subtle">You asked for</p>
            <p className="mt-0.5 text-body font-medium text-fg">{newDates}</p>
          </div>

          {/*
            * What it would cost, and the word WOULD doing real work.
            *
            * This is the question a guest actually has, and the answer has to
            * be unambiguous about whether money has moved. It has not.
            */}
          {costsMore && (
            <Alert tone="info" icon={Clock} title="Nothing has been charged yet">
              <p>
                These dates cost{" "}
                <strong>{formatMoney(request.deltaMinor, currency)} more</strong> than your current
                booking — {formatMoney(request.quotedTotalMinor, currency)} instead of{" "}
                {formatMoney(request.currentTotalMinor, currency)}.
              </p>
              <p className="mt-2">
                That difference covers the new nights at their own rate, plus the service fee and
                tax on them. You will only be asked to pay it <strong>if the host accepts</strong>,
                and you will pay it here on your trip page — nothing is taken from your card
                automatically.
              </p>
            </Alert>
          )}

          {costsLess && (
            <Alert tone="info" icon={Clock} title="Nothing has changed yet">
              These dates cost{" "}
              <strong>{formatMoney(Math.abs(request.deltaMinor), currency)} less</strong>. If the
              host accepts, the difference goes back to your original payment method.
            </Alert>
          )}

          {!costsMore && !costsLess && (
            <Alert tone="info" icon={Clock} title="Nothing has changed yet">
              These dates cost the same as your current booking. If the host accepts, there is
              nothing more to pay.
            </Alert>
          )}

          <p className="text-body-sm text-fg-subtle">
            Your original booking stands until the host answers. If they decline, nothing about it
            changes.
          </p>
        </div>
      </Card>
    );
  }

  /* ----------------------------------------------------------- accepted -- */
  if (request.status === "accepted") {
    return (
      <Card>
        <CardHeader
          title="Your dates were changed"
          description={`The host accepted. Your stay now runs ${newDates}.`}
        />
        <div className="space-y-4 px-5 pb-5">
          {costsMore && balanceDueMinor > 0 ? (
            <Alert tone="warning" icon={CalendarSync} title="There is a balance to pay">
              <p>
                The new dates cost{" "}
                <strong>{formatMoney(request.deltaMinor, currency)} more</strong>, so that amount
                is now outstanding on this booking.
              </p>
              <p className="mt-2">
                It covers the extra nights at their rate, together with the service fee and tax on
                them. Your booking is confirmed for the new dates; paying the balance settles it.
              </p>
              <div className="mt-3">
                {/* The payment card is further down this same page — a link
                    back to /trips/[ref] looked like a button that did nothing. */}
                <Button size="sm" asChild>
                  <a href="#pay">Pay the balance</a>
                </Button>
              </div>
            </Alert>
          ) : costsMore ? (
            <Alert tone="success" icon={CheckCircle2} title="Paid in full">
              You paid the {formatMoney(request.deltaMinor, currency)} difference. Nothing is
              outstanding on this booking.
            </Alert>
          ) : costsLess ? (
            <Alert tone="success" icon={CheckCircle2} title="A refund is on its way">
              The new dates cost {formatMoney(Math.abs(request.deltaMinor), currency)} less. That
              difference goes back to your original payment method within a few working days —
              nothing is needed from you.
            </Alert>
          ) : (
            <Alert tone="success" icon={CheckCircle2} title="Nothing more to pay">
              The new dates cost the same as before, so there is no balance either way.
            </Alert>
          )}

          {request.decisionNote && (
            <p className="rounded-lg bg-bg-subtle p-3 text-body-sm text-fg-muted">
              From your host: “{request.decisionNote}”
            </p>
          )}
        </div>
      </Card>
    );
  }

  /* ----------------------------------------------------------- declined -- */
  return (
    <Card>
      <CardHeader title="Your date change was declined" />
      <div className="space-y-3 px-5 pb-5">
        <Alert tone="info" icon={XCircle}>
          Your original booking is unchanged and still confirmed — {" "}
          {formatDate(request.currentCheckIn, "en-GB", "long")} –{" "}
          {formatDate(request.currentCheckOut, "en-GB", "long")}. Nothing has been charged.
        </Alert>
        {request.decisionNote && (
          <p className="rounded-lg bg-bg-subtle p-3 text-body-sm text-fg-muted">
            From your host: “{request.decisionNote}”
          </p>
        )}
      </div>
    </Card>
  );
}

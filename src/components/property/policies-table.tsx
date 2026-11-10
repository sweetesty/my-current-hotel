"use client";

import * as React from "react";
import * as Accordion from "@radix-ui/react-accordion";
import * as Icons from "lucide-react";
import {
  Baby, Ban, CalendarX2, ChevronDown, Cigarette, CreditCard, Dog, Info,
  LogIn, LogOut, PartyPopper, ShieldAlert, UserCheck, Volume2,
} from "lucide-react";

import { CANCELLATION_POLICIES } from "@/lib/data/taxonomy";
import type { Property } from "@/lib/data/types";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

type Row = {
  key: string;
  icon: React.ElementType;
  label: string;
  content: React.ReactNode;
};

/**
 * The complete policy set, as a table.
 *
 * Deliberately exhaustive and deliberately above the fold on mobile. Every row
 * here is something a guest can be surprised by at the door — age limits,
 * children not permitted, a damage deposit, a party ban. Burying any of it in
 * prose is how a listing earns a one-star review it did not deserve.
 */
export function PoliciesTable({ property }: { property: Property }) {
  const policy = CANCELLATION_POLICIES[property.cancellationTier];
  const unit = property.units[0]!;
  const rules = property.houseRules;

  const rows: Row[] = [
    {
      key: "check-in",
      icon: LogIn,
      label: "Check-in",
      content: (
        <>
          <p className="text-body text-fg">From {property.checkInFrom}</p>
          <p className="mt-1 text-body-sm text-fg-muted">
            {property.amenityKeys.includes("self_checkin")
              ? "Self check-in with a keypad. Your code arrives 48 hours before arrival and works from your check-in time."
              : property.amenityKeys.includes("24h_reception")
                ? "Reception is staffed 24 hours. Bring photo ID matching the name on the booking."
                : "Your host will meet you. Message them with your arrival time once you've booked."}
          </p>
        </>
      ),
    },
    {
      key: "check-out",
      icon: LogOut,
      label: "Check-out",
      content: (
        <>
          <p className="text-body text-fg">By {property.checkOutBy}</p>
          <p className="mt-1 text-body-sm text-fg-muted">
            Late check-out may be possible — ask the host rather than assuming.
          </p>
        </>
      ),
    },
    {
      key: "cancellation",
      icon: CalendarX2,
      label: "Cancellation & prepayment",
      content: (
        <>
          <p className="flex items-center gap-2 text-body font-medium text-fg">
            {policy.label}
          </p>
          <p className="mt-1 text-body-sm text-fg-muted">{policy.summary}</p>
          <ul className="mt-3 space-y-1.5">
            {policy.rules.map((rule) => (
              <li
                key={rule.cutoffHoursBefore}
                className="flex items-center justify-between gap-4 rounded-md bg-bg-subtle px-3 py-2 text-body-sm"
              >
                <span className="text-fg-muted">
                  {rule.cutoffHoursBefore === 0
                    ? "Less than 24 hours before, or after check-in"
                    : `More than ${Math.round(rule.cutoffHoursBefore / 24) || 1} day${
                        Math.round(rule.cutoffHoursBefore / 24) === 1 ? "" : "s"
                      } before check-in`}
                </span>
                <span className="shrink-0 font-semibold text-fg tnum">{rule.refundPct}% back</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-body-sm text-fg-subtle">
            We show you the exact refund figure before you confirm any cancellation.
          </p>
        </>
      ),
    },
    {
      key: "payment",
      icon: CreditCard,
      label: "Payment",
      content: (
        <>
          <p className="text-body text-fg">
            Paid in full at booking, in {property.currency}.
          </p>
          <p className="mt-1 text-body-sm text-fg-muted">
            We hold your payment and release the host&apos;s share 24 hours after you check in. If
            the property isn&apos;t as described, tell us within that window.
          </p>
        </>
      ),
    },
    ...((unit.securityDepositMinor ?? 0) > 0
      ? [
          {
            key: "deposit",
            icon: ShieldAlert,
            label: "Damage deposit",
            content: (
              <>
                <p className="text-body text-fg">
                  Up to {formatMoney(unit.securityDepositMinor ?? 0, property.currency)}
                </p>
                <p className="mt-1 text-body-sm text-fg-muted">
                  Not charged up front. If the host claims for damage, you&apos;ll be told what for
                  and can dispute it before anything is taken.
                </p>
              </>
            ),
          },
        ]
      : []),
    {
      key: "children",
      icon: Baby,
      label: "Children & beds",
      content: (
        <>
          <p className="text-body text-fg">
            {unit.maxChildren > 0
              ? `Children welcome — up to ${unit.maxChildren} in this room.`
              : "This property doesn't accept children."}
          </p>
          <p className="mt-1 text-body-sm text-fg-muted">
            {unit.maxChildren > 0
              ? "Infants under 2 usually stay free but aren't counted in the capacity. Ask the host about a cot."
              : "The layout or local licensing makes it unsuitable for under-18s."}
          </p>
        </>
      ),
    },
    {
      key: "age",
      icon: UserCheck,
      label: "Age restriction",
      content: <p className="text-body text-fg">The lead guest must be 18 or over.</p>,
    },
    {
      key: "pets",
      icon: Dog,
      label: "Pets",
      content: (
        <p className="text-body text-fg">
          {rules.pets
            ? "Pets are allowed. Tell the host in advance — charges may apply."
            : "Pets are not allowed."}
        </p>
      ),
    },
    {
      key: "smoking",
      icon: Cigarette,
      label: "Smoking",
      content: (
        <p className="text-body text-fg">
          {rules.smoking ? "Smoking is permitted." : "Smoking is not permitted anywhere on the property."}
        </p>
      ),
    },
    {
      key: "parties",
      icon: PartyPopper,
      label: "Parties & events",
      content: (
        <p className="text-body text-fg">
          {rules.parties
            ? "Events are allowed with the host's prior agreement."
            : "Parties and events are not allowed."}
        </p>
      ),
    },
    ...(rules.quietHoursFrom
      ? [
          {
            key: "quiet",
            icon: Volume2,
            label: "Quiet hours",
            content: (
              <p className="text-body text-fg tnum">
                {rules.quietHoursFrom} – {rules.quietHoursTo}
              </p>
            ),
          },
        ]
      : []),
    {
      key: "stay-length",
      icon: Info,
      label: "Length of stay",
      content: (
        <p className="text-body text-fg tnum">
          Minimum {property.minNights} night{property.minNights === 1 ? "" : "s"}, maximum{" "}
          {property.maxNights} nights.
        </p>
      ),
    },
  ];

  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <dl className="divide-y divide-border-subtle">
        {rows.map((row) => (
          <div key={row.key} className="grid gap-2 p-4 sm:grid-cols-[200px_1fr] sm:gap-6 sm:p-5">
            <dt className="flex items-start gap-2.5">
              <row.icon className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
              <span className="text-body font-medium text-fg">{row.label}</span>
            </dt>
            <dd className="min-w-0">{row.content}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ------------------------------------------------------------ fine print */

export function FinePrint({ property }: { property: Property }) {
  const unit = property.units[0]!;

  const items = [
    "Photo ID matching the booking name is required at check-in.",
    "Special requests can't be guaranteed and may carry a charge. The host confirms what's possible after you book.",
    `Tell the host your expected arrival time — check-in is from ${property.checkInFrom}, and unannounced late arrivals may not be let in.`,
    ...(property.houseRules.quietHoursFrom
      ? [`Quiet hours are ${property.houseRules.quietHoursFrom}–${property.houseRules.quietHoursTo}. Neighbours live here permanently.`]
      : []),
    ...(!property.houseRules.parties
      ? ["This property does not accept stag, hen or similar parties."]
      : []),
    ...((unit.securityDepositMinor ?? 0) > 0
      ? [`You may be asked to cover damage up to ${formatMoney(unit.securityDepositMinor ?? 0, property.currency)}, evidenced and disputable.`]
      : []),
    ...(property.registrationNumber
      ? [`Short-let registration number ${property.registrationNumber}.`]
      : []),
    "Keep payment and messages on the platform. Bookings arranged elsewhere aren't covered by our refund guarantee, damage cover or dispute process.",
  ];

  return (
    <div className="rounded-xl border border-border bg-bg-subtle p-5">
      <h3 className="mb-1 text-h3">The fine print</h3>
      <p className="mb-4 text-body-sm text-fg-muted">
        Things worth knowing before you book, not after.
      </p>
      <ul className="space-y-2.5">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-2.5 text-body-sm text-fg">
            <span className="mt-2 size-1 shrink-0 rounded-full bg-fg-subtle" aria-hidden />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ FAQ */

/**
 * FAQs are generated from the listing's own data, so they can never contradict
 * it. A hand-written FAQ that says "we have parking" while the amenity list
 * says otherwise is worse than no FAQ at all.
 */
export function PropertyFaq({ property }: { property: Property }) {
  const unit = property.units[0]!;
  const policy = CANCELLATION_POLICIES[property.cancellationTier];
  const roomTotal = property.units.reduce((n, u) => n + u.instanceCount, 0);

  const faqs = [
    {
      q: `How many guests can stay at ${property.title}?`,
      a: `Up to ${property.maxOccupancy} guests${
        property.units.length > 1
          ? `, depending on which of the ${property.units.length} room types you book.`
          : `, across ${unit.bedrooms || "a studio"}${unit.bedrooms ? ` bedroom${unit.bedrooms === 1 ? "" : "s"}` : ""} with ${unit.beds} bed${unit.beds === 1 ? "" : "s"}.`
      }`,
    },
    {
      q: "What are the check-in and check-out times?",
      a: `Check-in is from ${property.checkInFrom} and check-out is by ${property.checkOutBy}. ${
        property.amenityKeys.includes("self_checkin")
          ? "Self check-in means arrival time is flexible."
          : "Message the host if you'll arrive outside those hours."
      }`,
    },
    {
      q: "How much does it cost to stay here?",
      a: `Rates start at ${formatMoney(property.minNightlyMinor, property.currency)} per night${
        unit.cleaningFeeMinor > 0
          ? `, plus a one-off ${formatMoney(unit.cleaningFeeMinor, property.currency)} cleaning fee`
          : ""
      }. Enter your dates to see the complete total — taxes and fees included, nothing added later.`,
    },
    {
      q: "Can I cancel my booking?",
      a: `${policy.label} policy: ${policy.summary} You'll always see the exact refund amount before confirming a cancellation.`,
    },
    {
      q: "How far is it from the centre?",
      a: property.distanceToCentreKm != null
        ? `About ${property.distanceToCentreKm} km from the centre of ${property.city}, in ${property.neighbourhood ?? property.city}.`
        : `It's in ${property.neighbourhood ?? property.city}, ${property.country}.`,
    },
    ...(property.units.length > 1
      ? [{
          q: "What room types are available?",
          a: `${property.units.length} room types across ${roomTotal} rooms: ${property.units
            .map((u) => u.name)
            .join(", ")}. Each is booked separately and priced on its own.`,
        }]
      : []),
    {
      q: "Is breakfast included?",
      a: property.amenityKeys.includes("breakfast")
        ? "Yes, breakfast is included in the rate."
        : "No, breakfast isn't included.",
    },
    {
      q: "Is there parking?",
      a: property.amenityKeys.includes("free_parking")
        ? "Yes, free parking is available."
        : property.amenityKeys.includes("secure_parking")
          ? "Yes, secure parking is available."
          : "No parking is provided at this property.",
    },
  ];

  return (
    <Accordion.Root type="single" collapsible className="divide-y divide-border-subtle rounded-xl border border-border">
      {faqs.map((faq, i) => (
        <Accordion.Item key={i} value={`faq-${i}`}>
          <Accordion.Header>
            <Accordion.Trigger
              className={cn(
                "group flex w-full items-center justify-between gap-4 p-4 text-left sm:p-5",
                "text-body font-medium text-fg transition-colors hover:bg-bg-subtle",
              )}
            >
              {faq.q}
              <ChevronDown
                className="size-4 shrink-0 text-fg-muted transition-transform duration-200 group-data-[state=open]:rotate-180"
                aria-hidden
              />
            </Accordion.Trigger>
          </Accordion.Header>
          <Accordion.Content className="overflow-hidden data-[state=closed]:animate-none data-[state=open]:animate-fade-in">
            <p className="px-4 pb-4 text-body text-fg-muted sm:px-5 sm:pb-5">{faq.a}</p>
          </Accordion.Content>
        </Accordion.Item>
      ))}
    </Accordion.Root>
  );
}

/** Highlighted facilities row, like the "Most popular facilities" strip. */
export function PopularFacilities({ amenityKeys }: { amenityKeys: string[] }) {
  const POPULAR = [
    ["wifi", "Wifi", "Free Wi-Fi"],
    ["pool", "Waves", "Swimming pool"],
    ["breakfast", "Croissant", "Breakfast"],
    ["generator", "Zap", "Backup power"],
    ["air_conditioning", "Wind", "Air conditioning"],
    ["free_parking", "CircleParking", "Free parking"],
    ["security_24h", "ShieldCheck", "24-hour security"],
    ["kitchen", "CookingPot", "Kitchen"],
  ] as const;

  const present = POPULAR.filter(([key]) => amenityKeys.includes(key));
  if (!present.length) return null;

  return (
    <ul className="flex flex-wrap gap-x-6 gap-y-3">
      {present.map(([key, icon, label]) => (
        <li key={key} className="flex items-center gap-2 text-body text-fg">
          <CategoryIconInline name={icon} />
          {label}
        </li>
      ))}
    </ul>
  );
}

function CategoryIconInline({ name }: { name: string }) {
  const Icon = (Icons as unknown as Record<string, React.ElementType>)[name] ?? Ban;
  return <Icon className="size-4 text-success" aria-hidden />;
}


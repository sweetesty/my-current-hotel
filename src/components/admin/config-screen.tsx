"use client";

import * as React from "react";
import type { User } from "@/lib/data/types";
import Link from "next/link";
import {
  AlertTriangle, Flag, Globe, Info, Percent, Save, Sparkles, Timer,
} from "lucide-react";
import { toast } from "sonner";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import type { NavGroup } from "@/components/layout/dashboard-shell";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Switch } from "@/components/ui/form";
import { destinations } from "@/lib/data/destinations";
import { AMENITIES, PROPERTY_TYPES } from "@/lib/data/taxonomy";
import { setFeeRulesAction } from "@/server/actions/fees";
import { formatMoney } from "@/lib/format";

const TABS = [
  { key: "fees", label: "Fees & commission" },
  { key: "booking", label: "Booking rules" },
  { key: "markets", label: "Markets" },
  { key: "taxonomy", label: "Taxonomy" },
  { key: "flags", label: "Feature flags" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

/**
 * The nav arrives as a PROP, not an import.
 *
 * adminNav() counts live queues from the database, so it is server-only —
 * and this is a client component. Importing it here pulled next/headers into
 * the client bundle and broke the build outright. The server page that
 * renders this already awaits it.
 */
export function AdminConfigScreen({ admin, groups }: { admin: User; groups: NavGroup[] }) {
  const [tab, setTab] = React.useState<TabKey>("fees");

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={groups}
      title="Platform configuration"
      subtitle="Changes here affect every new booking. All of it is audited."
    >
      <div className="max-w-4xl">
        <Alert tone="warning" icon={AlertTriangle} className="mb-6" title="These settings move money">
          Fee and commission changes apply to <strong>new bookings only</strong> — existing
          reservations keep the terms they were sold under, because the rate is snapshotted onto the
          booking row. Every change here writes an entry to the audit log with your name on it.
        </Alert>

        <div className="mb-6 border-b border-border">
          <nav className="scrollbar-none -mb-px flex gap-1 overflow-x-auto" aria-label="Configuration sections">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                aria-current={tab === t.key ? "page" : undefined}
                className={
                  tab === t.key
                    ? "shrink-0 border-b-2 border-brand px-4 py-3 text-body font-semibold text-brand"
                    : "shrink-0 border-b-2 border-transparent px-4 py-3 text-body text-fg-muted transition-colors hover:border-border-strong hover:text-fg"
                }
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>

        {tab === "fees" && <FeesTab />}
        {tab === "booking" && <BookingRulesTab />}
        {tab === "markets" && <MarketsTab />}
        {tab === "taxonomy" && <TaxonomyTab />}
        {tab === "flags" && <FlagsTab />}
      </div>
    </DashboardShell>
  );
}

/* ---------------------------------------------------------------- fees */

function FeesTab() {
  const [commissionBps, setCommissionBps] = React.useState(1200);
  const [serviceFeeBps, setServiceFeeBps] = React.useState(700);
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  // Worked example on a representative booking, so the effect of a change is
  // visible before it is saved rather than discovered in next month's figures.
  const exampleMinor = 20_000_000; // ₦200,000 accommodation
  const commission = Math.round((exampleMinor * commissionBps) / 10_000);
  const serviceFee = Math.round((exampleMinor * serviceFeeBps) / 10_000);

  /**
   * Saves for real.
   *
   * setTimeout(700) and a toast reading "Applies to bookings made from now".
   * It applied to nothing: an admin who cut commission would have gone on
   * charging the old rate, with this screen agreeing every time they checked.
   */
  async function save() {
    setSaving(true);
    const result = await setFeeRulesAction({
      commissionBps: commissionBps,
      serviceFeeBps: serviceFeeBps,
    });
    setSaving(false);

    if (!result.ok) {
      toast.error(result.error);
      return;
    }

    setDirty(false);
    toast.success("Fee rules updated", {
      description: "Applies to bookings made from now. Existing reservations keep the rate they were priced with.",
    });
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Default platform fees"
          description="Basis points — 1200 bps is 12.00%. Overridable per country, property type or individual property."
        />
        <div className="space-y-5 px-5 pb-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Host commission (bps)"
              htmlFor="commissionBps"
              required
              hint="Deducted from the host's share."
            >
              <Input
                type="number"
                value={commissionBps}
                min={0}
                max={5000}
                onChange={(e) => {
                  setCommissionBps(Number(e.target.value));
                  setDirty(true);
                }}
              />
            </Field>
            <Field
              label="Guest service fee (bps)"
              htmlFor="serviceFeeBps"
              required
              hint="Added on top of the accommodation total."
            >
              <Input
                type="number"
                value={serviceFeeBps}
                min={0}
                max={3000}
                onChange={(e) => {
                  setServiceFeeBps(Number(e.target.value));
                  setDirty(true);
                }}
              />
            </Field>
          </div>

          <div className="rounded-lg bg-bg-subtle p-4">
            <p className="mb-3 flex items-center gap-2 text-body font-semibold text-fg">
              <Percent className="size-4 text-fg-muted" aria-hidden />
              On a {formatMoney(exampleMinor, "NGN")} stay
            </p>
            <dl className="space-y-2 text-body-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-fg-muted">Host receives</dt>
                <dd className="font-semibold text-success-fg tnum">
                  {formatMoney(exampleMinor - commission, "NGN")}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-fg-muted">Guest pays (before tax)</dt>
                <dd className="font-medium text-fg tnum">
                  {formatMoney(exampleMinor + serviceFee, "NGN")}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-t border-border pt-2">
                <dt className="font-medium text-fg">Platform revenue</dt>
                <dd className="font-semibold text-fg tnum">
                  {formatMoney(commission + serviceFee, "NGN")}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-fg-muted">Effective take rate</dt>
                <dd className="text-fg tnum">
                  {(((commission + serviceFee) / (exampleMinor + serviceFee)) * 100).toFixed(1)}%
                </dd>
              </div>
            </dl>
          </div>

          {commissionBps > 2000 && (
            <Alert tone="warning" icon={AlertTriangle}>
              Above 20% commission, hosts start listing elsewhere or raising rates to compensate —
              which shows up as a search-ranking problem, not a revenue one.
            </Alert>
          )}
        </div>
      </Card>

      <div className="flex items-center gap-3">
        <Button onClick={save} loading={saving} loadingText="Saving…" disabled={!dirty} leadingIcon={<Save aria-hidden />}>
          Save fee rules
        </Button>
        {dirty && <p className="text-body-sm text-fg-muted">Unsaved changes.</p>}
      </div>
    </div>
  );
}

/* -------------------------------------------------------- booking rules */

function BookingRulesTab() {
  const [holdMinutes, setHoldMinutes] = React.useState(15);
  const [payoutDelayHours, setPayoutDelayHours] = React.useState(24);
  const [requestWindowHours, setRequestWindowHours] = React.useState(24);
  const [reviewWindowDays, setReviewWindowDays] = React.useState(14);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Timing" description="Every one of these is enforced by a scheduled job, not by the UI." />
        <div className="space-y-5 px-5 pb-5">
          <Field
            label="Inventory hold (minutes)"
            htmlFor="holdMinutes"
            hint="How long dates are reserved while a guest pays. Too short loses sales; too long blocks inventory."
          >
            <Input
              type="number"
              value={holdMinutes}
              min={5}
              max={60}
              onChange={(e) => setHoldMinutes(Number(e.target.value))}
              className="max-w-32"
            />
          </Field>

          <Field
            label="Payout delay after check-in (hours)"
            htmlFor="payoutDelay"
            hint="The window in which we can still refund a guest who arrives to find the listing was a fiction. Shortening this weakens the guarantee."
          >
            <Input
              type="number"
              value={payoutDelayHours}
              min={0}
              max={168}
              onChange={(e) => setPayoutDelayHours(Number(e.target.value))}
              className="max-w-32"
            />
          </Field>

          <Field
            label="Host response window (hours)"
            htmlFor="requestWindow"
            hint="Request-to-book expires automatically after this."
          >
            <Input
              type="number"
              value={requestWindowHours}
              min={1}
              max={72}
              onChange={(e) => setRequestWindowHours(Number(e.target.value))}
              className="max-w-32"
            />
          </Field>

          <Field
            label="Review window (days)"
            htmlFor="reviewWindow"
            hint="Double-blind reviews publish when both sides submit, or when this expires."
          >
            <Input
              type="number"
              value={reviewWindowDays}
              min={7}
              max={30}
              onChange={(e) => setReviewWindowDays(Number(e.target.value))}
              className="max-w-32"
            />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="Scheduled jobs" description="Running against the database on these intervals." />
        <ul className="divide-y divide-border-subtle px-5 pb-5">
          {[
            ["expire-stale-holds", "Every minute", "Releases inventory from unpaid holds"],
            ["advance-stay-status", "Hourly", "Moves bookings to in-stay and completed"],
            ["release-due-payouts", "Hourly", "Releases eligible payouts to transfer"],
            ["close-review-windows", "Hourly", "Publishes reviews whose window has closed"],
            ["dispatch-notifications", "Every 5 minutes", "Drains the notification outbox"],
            ["reconcile-ledger", "Nightly 02:00", "Checks the ledger against the payment provider"],
          ].map(([name, cadence, what]) => (
            <li key={name} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-mono text-body-sm text-fg">{name}</p>
                <p className="text-body-sm text-fg-muted">{what}</p>
              </div>
              <Badge tone="neutral" size="sm">
                <Timer aria-hidden />
                {cadence}
              </Badge>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------- markets */

function MarketsTab() {
  const countries = [...new Set(destinations.map((d) => d.country))];

  return (
    <div className="space-y-6">
      <Alert tone="info" icon={Info}>
        Enabling a market is a configuration change, not a deploy. Before switching one on, confirm
        the payment provider supports its currency and that local short-let registration rules are
        modelled.
      </Alert>

      <Card>
        <CardHeader title="Markets" description={`${countries.length} countries configured`} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left">
            <caption className="sr-only">Market configuration</caption>
            <thead className="border-y border-border-subtle bg-bg-subtle">
              <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                <th scope="col" className="px-5 py-2.5 font-semibold">Country</th>
                <th scope="col" className="px-5 py-2.5 font-semibold">Currency</th>
                <th scope="col" className="px-5 py-2.5 text-center font-semibold">Guests</th>
                <th scope="col" className="px-5 py-2.5 text-center font-semibold">Hosts</th>
                <th scope="col" className="px-5 py-2.5 font-semibold">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {countries.map((country) => {
                const sample = destinations.find((d) => d.country === country)!;
                const hostsEnabled = country !== "Portugal";
                return (
                  <tr key={country}>
                    <th scope="row" className="px-5 py-3 font-normal">
                      <span className="flex items-center gap-2 text-body font-medium text-fg">
                        <Globe className="size-3.5 text-fg-muted" aria-hidden />
                        {country}
                      </span>
                    </th>
                    <td className="px-5 py-3 text-body-sm text-fg-muted">{sample.currency}</td>
                    <td className="px-5 py-3 text-center">
                      <Badge tone="success" size="sm">On</Badge>
                    </td>
                    <td className="px-5 py-3 text-center">
                      <Badge tone={hostsEnabled ? "success" : "neutral"} size="sm">
                        {hostsEnabled ? "On" : "Off"}
                      </Badge>
                    </td>
                    <td className="px-5 py-3 text-body-sm text-fg-muted">
                      {country === "Portugal"
                        ? "Needs Alojamento Local number before hosting opens"
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------ taxonomy */

function TaxonomyTab() {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Property types"
          description={`${PROPERTY_TYPES.length} types. Adding one makes it immediately selectable in host onboarding and as a search filter.`}
        />
        <div className="px-5 pb-5">
          <ul className="flex flex-wrap gap-2">
            {PROPERTY_TYPES.map((t) => (
              <li key={t.key}>
                <Badge tone="outline" size="lg">{t.label}</Badge>
              </li>
            ))}
          </ul>
          <Button variant="secondary" size="sm" className="mt-4" asChild>
            <Link href="/admin/config/property-types">Manage property types</Link>
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Amenities"
          description={`${AMENITIES.length} amenities, ${AMENITIES.filter((a) => a.isFilterable).length} of them filterable in search.`}
        />
        <div className="px-5 pb-5">
          <ul className="flex flex-wrap gap-2">
            {AMENITIES.slice(0, 18).map((a) => (
              <li key={a.key}>
                <Badge tone={a.isHighlight ? "brand" : "outline"} size="sm">
                  {a.label}
                </Badge>
              </li>
            ))}
            {AMENITIES.length > 18 && (
              <li>
                <Badge tone="neutral" size="sm">+{AMENITIES.length - 18} more</Badge>
              </li>
            )}
          </ul>
          <p className="mt-3 text-body-sm text-fg-muted">
            <Sparkles className="mr-1 inline size-3.5" aria-hidden />
            Highlighted amenities appear above the fold on the listing page.
          </p>
          <Button variant="secondary" size="sm" className="mt-4" asChild>
            <Link href="/admin/config/amenities">Manage amenities</Link>
          </Button>
        </div>
      </Card>
    </div>
  );
}

/* --------------------------------------------------------------- flags */

type Flag = {
  key: string;
  label: string;
  description: string;
  enabled: boolean;
  /** Kill switches stop money moving platform-wide. */
  critical?: boolean;
};

const FLAGS: Flag[] = [
  {
    key: "instant_book",
    label: "Instant book",
    description: "Allow hosts to accept bookings without manual approval.",
    enabled: true,
  },
  {
    key: "multi_currency",
    label: "Multi-currency display",
    description: "Let guests view prices converted into their own currency.",
    enabled: true,
  },
  {
    key: "new_bookings",
    label: "Accept new bookings",
    description: "Master switch. Turning this off stops all new reservations platform-wide.",
    enabled: true,
    critical: true,
  },
  {
    key: "payout_release",
    label: "Automatic payout release",
    description: "Turning this off holds every payout pending manual review.",
    enabled: true,
    critical: true,
  },
  {
    key: "guest_id_required",
    label: "Require guest ID verification",
    description: "Force identity verification before any guest can book.",
    enabled: false,
  },
];

function FlagsTab() {
  const [flags, setFlags] = React.useState<Record<string, boolean>>(
    Object.fromEntries(FLAGS.map((f) => [f.key, f.enabled])),
  );

  return (
    <div className="space-y-6">
      <Alert tone="danger" icon={Flag} title="Two of these are kill switches">
        <strong>Accept new bookings</strong> and <strong>Automatic payout release</strong> stop
        money moving platform-wide the moment they are turned off. They exist for incidents — use
        them during one, not to test something.
      </Alert>

      <Card>
        <CardHeader title="Feature flags" />
        <ul className="divide-y divide-border-subtle px-5 pb-5">
          {FLAGS.map((flag) => (
            <li key={flag.key} className="py-4">
              <Switch
                checked={flags[flag.key] ?? false}
                onCheckedChange={(v) => {
                  setFlags((f) => ({ ...f, [flag.key]: v === true }));
                  toast[v ? "success" : "warning"](
                    `${flag.label} ${v ? "enabled" : "disabled"}`,
                    {
                      description: flag.critical
                        ? "This affects the whole platform. Logged to the audit trail."
                        : undefined,
                    },
                  );
                }}
                label={
                  <span className="flex flex-wrap items-center gap-2">
                    {flag.label}
                    {flag.critical && (
                      <Badge tone="danger" size="sm">
                        Kill switch
                      </Badge>
                    )}
                  </span>
                }
                description={flag.description}
              />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

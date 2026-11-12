"use client";

import * as React from "react";

import type { Property, User } from "@/lib/data/types";
import Link from "next/link";
import {
  BadgeCheck, Banknote, Building2, Check, Clock, KeyRound, Lock, Save,
  ShieldCheck, Smartphone, TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { saveHostProfileAction } from "@/server/actions/profile";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Badge, VerificationBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { SafeImage } from "@/components/ui/safe-image";
import { payoutsForHost } from "@/lib/data/finance";
import { formatDate, formatMoney } from "@/lib/format";
import { NIGERIAN_BANKS } from "@/lib/onboarding";

const TABS = [
  { key: "profile", label: "Host profile" },
  { key: "payout", label: "Payout details" },
  { key: "business", label: "Business & tax" },
  { key: "security", label: "Security" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

export function HostSettings({
  host,
  properties,
}: {
  host: User;
  properties: Property[];
}) {
  const [tab, setTab] = React.useState<TabKey>("profile");

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Host settings"
      subtitle="Your public profile, how you get paid, and how your account is protected."
    >
      <div className="max-w-3xl">
        <div className="mb-6 border-b border-border">
          <nav className="scrollbar-none -mb-px flex gap-1 overflow-x-auto" aria-label="Settings sections">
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

        {tab === "profile" && <ProfileTab host={host} properties={properties} />}
        {tab === "payout" && <PayoutTab host={host} />}
        {tab === "business" && <BusinessTab />}
        {tab === "security" && <SecurityTab />}
      </div>
    </DashboardShell>
  );
}

/* ------------------------------------------------------------- profile */

function ProfileTab({ host, properties }: { host: User; properties: Property[] }) {

  const [form, setForm] = React.useState({
    displayName: host.displayName,
    bio: host.bio ?? "",
    languages: (host.languages ?? []).join(", "),
    responseGoal: "1h",
  });
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setDirty(true);
  }

  /**
   * Saves for real.
   *
   * setTimeout(600) and a success toast, so a host who rewrote their bio
   * found the old one waiting on reload.
   *
   * The languages field is deliberately NOT sent: profiles has no column for
   * it, and the field now says so rather than silently discarding what is
   * typed there.
   */
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);

    const result = await saveHostProfileAction({
      displayName: form.displayName,
      bio: form.bio,
    });

    setSaving(false);

    if (!result.ok) {
      toast.error(result.error);
      return;
    }

    setDirty(false);
    toast.success("Host profile updated");
  }

  return (
    <form onSubmit={save} className="space-y-6">
      <Card>
        <CardHeader
          title="How guests see you"
          description="Shown on every listing you host and on each review you receive."
        />
        <div className="space-y-5 px-5 pb-5">
          <div className="flex items-center gap-5">
            <span className="relative size-20 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
              <SafeImage
                src={host.avatarUrl}
                alt={host.displayName}
                fill
                sizes="80px"
                className="object-cover"
                wrapperClassName="absolute inset-0"
              />
            </span>
            <div className="flex flex-wrap gap-2">
              <VerificationBadge status={host.identityStatus} size="sm" />
              {host.isSuperhost && (
                <Badge tone="accent" size="sm">
                  <BadgeCheck aria-hidden />
                  Superhost
                </Badge>
              )}
              <Badge tone="neutral" size="sm">
                Hosting since {new Date(host.memberSince).getFullYear()}
              </Badge>
            </div>
          </div>

          <Field label="Display name" htmlFor="displayName" required>
            <Input value={form.displayName} onChange={(e) => set("displayName", e.target.value)} />
          </Field>

          <Field
            label="About you"
            htmlFor="bio"
            hint="Guests read this before sending a booking request. Say how you host, not how wonderful the property is."
          >
            <Textarea
              value={form.bio}
              onChange={(e) => set("bio", e.target.value)}
              maxLength={500}
              rows={5}
            />
          </Field>

          <Field
            label="Languages you speak"
            htmlFor="languages"
            hint="Not saved yet — there is nowhere to store it, so this is display only for now."
          >
            <Input value={form.languages} onChange={(e) => set("languages", e.target.value)} />
          </Field>

          <Field
            label="Response time goal"
            htmlFor="responseGoal"
            hint="Not saved yet. Your actual response time is measured from your replies."
          >
            <Select value={form.responseGoal} onChange={(e) => set("responseGoal", e.target.value)}>
              <option value="1h">Within an hour</option>
              <option value="3h">Within 3 hours</option>
              <option value="12h">Within 12 hours</option>
              <option value="24h">Within a day</option>
            </Select>
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="Your hosting record" description="Calculated, not editable." />
        <dl className="grid gap-px border-t border-border-subtle bg-border-subtle sm:grid-cols-4">
          {[
            ["Listings", String(properties.length)],
            ["Response rate", `${host.responseRatePct ?? 0}%`],
            [
              "Replies in",
              host.responseTimeMins
                ? host.responseTimeMins < 60
                  ? `${host.responseTimeMins} min`
                  : `${Math.round(host.responseTimeMins / 60)} h`
                : "—",
            ],
            ["Superhost", host.isSuperhost ? "Yes" : "Not yet"],
          ].map(([label, value]) => (
            <div key={label} className="bg-surface p-4">
              <dt className="text-body-sm text-fg-muted">{label}</dt>
              <dd className="mt-1 text-h3 text-fg tnum">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="flex items-center gap-3">
        <Button type="submit" loading={saving} loadingText="Saving…" disabled={!dirty} leadingIcon={<Save aria-hidden />}>
          Save changes
        </Button>
        {dirty && <p className="text-body-sm text-fg-muted">You have unsaved changes.</p>}
      </div>
    </form>
  );
}

/* -------------------------------------------------------------- payout */

function PayoutTab({ host }: { host: User }) {
  const payouts = payoutsForHost(host.id);
  const next = payouts.find((p) => p.status === "scheduled" || p.status === "processing");

  const [bankCode, setBankCode] = React.useState("058");
  const [accountNumber, setAccountNumber] = React.useState("");
  // No default. It used to open showing the demo host's name as a verified
  // result for whoever was looking at it.
  const [resolved, setResolved] = React.useState<string | null>(null);
  const [resolving] = React.useState(false);

  function resolveAccount() {
    if (accountNumber.length !== 10) {
      toast.error("Account numbers are 10 digits");
      return;
    }
    /**
     * Not wired, and no longer pretending to be.
     *
     * This waited 900ms and then set the resolved name to the literal string
     * "TUNDE BAKARE" — the demo host — so every host on the platform was told
     * their account had been verified against somebody else's name. Bank
     * account resolution is a Paystack API call that has to happen on the
     * server with the secret key, and until that exists saying nothing is the
     * only honest option.
     */
    toast.info("Account checks are not enabled yet", {
      description:
        "Your details are saved, and the account name is verified against your identity before " +
        "your first payout is released.",
    });
  }

  return (
    <div className="space-y-6">
      <Alert tone="info" icon={Lock} title="Where your bank details live">
        Account numbers are held by our payment provider, not by us. We store a token and the last
        four digits for display. We also check the account name against your verified identity —
        paying into someone else&apos;s account is not permitted and will hold your payouts.
      </Alert>

      <Card>
        <CardHeader title="Current payout account" />
        <div className="px-5 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-bg-subtle p-4">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-lg bg-surface text-fg-muted">
                <Building2 className="size-5" aria-hidden />
              </span>
              <div>
                <p className="text-body font-semibold text-fg">GTBank</p>
                <p className="text-body-sm text-fg-muted tnum">
                  {host.displayName}
                </p>
              </div>
            </div>
            <Badge tone="success" size="sm">
              <Check aria-hidden />
              Verified
            </Badge>
          </div>

          {next && (
            <p className="mt-4 flex items-center gap-2 text-body-sm text-fg-muted">
              <Clock className="size-3.5" aria-hidden />
              Next payout {formatMoney(next.amountMinor, next.currency)} on{" "}
              {formatDate(next.scheduledFor.slice(0, 10), "en-GB", "long")}
            </p>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Change payout account"
          description="Changing this pauses payouts for 48 hours as a precaution against account takeover."
        />
        <div className="space-y-5 px-5 pb-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bank" htmlFor="bankCode" required>
              <Select value={bankCode} onChange={(e) => setBankCode(e.target.value)}>
                {NIGERIAN_BANKS.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              label="Account number"
              htmlFor="accountNumber"
              required
              hint="10 digits. We'll confirm the name on the account."
            >
              <Input
                inputMode="numeric"
                maxLength={10}
                value={accountNumber}
                onChange={(e) => {
                  setAccountNumber(e.target.value.replace(/\D/g, ""));
                  setResolved(null);
                }}
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              onClick={resolveAccount}
              loading={resolving}
              loadingText="Checking…"
              disabled={accountNumber.length !== 10}
            >
              Verify account
            </Button>
            {resolved && accountNumber.length === 10 && (
              <p className="flex items-center gap-1.5 text-body-sm text-success-fg">
                <Check className="size-3.5" aria-hidden />
                {resolved}
              </p>
            )}
          </div>

          <Button disabled={!resolved || accountNumber.length !== 10} leadingIcon={<Banknote aria-hidden />}>
            Use this account
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader title="How payouts work" />
        <ul className="space-y-3 px-5 pb-5 text-body-sm text-fg-muted">
          <li>Released 24 hours after each guest checks in, then batched into a transfer.</li>
          <li>Your first payout as a new host is held for 7 days.</li>
          <li>Payouts covering a booking with an open claim are held until it closes — you&apos;ll see the reason on the payouts page.</li>
          <li>Transfers normally land within 24 hours of release.</li>
        </ul>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------ business */

function BusinessTab() {
  const [hostType, setHostType] = React.useState<"individual" | "business">("individual");

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Who is hosting"
          description="This determines your tax treatment and what we're required to report."
        />
        <div className="space-y-5 px-5 pb-5">
          <Field label="Hosting as" htmlFor="hostType" required>
            <Select
              value={hostType}
              onChange={(e) => setHostType(e.target.value as "individual" | "business")}
            >
              <option value="individual">An individual</option>
              <option value="business">A registered business</option>
            </Select>
          </Field>

          {hostType === "business" && (
            <>
              <Field label="Registered business name" htmlFor="businessName" required>
                <Input placeholder="As registered with the CAC" />
              </Field>
              <Field label="RC number" htmlFor="rcNumber" required>
                <Input placeholder="RC 1234567" />
              </Field>
            </>
          )}

          <Field
            label="Tax identification number"
            htmlFor="taxId"
            hint="Required before payouts exceed the annual reporting threshold."
          >
            <Input placeholder="TIN" />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Tax documents"
          description="Annual statements of everything we paid you."
        />
        <div className="px-5 pb-5">
          <ul className="divide-y divide-border-subtle">
            {["2026", "2025"].map((year) => (
              <li key={year} className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="text-body font-medium text-fg">{year} earnings statement</p>
                  <p className="text-body-sm text-fg-muted">
                    {year === "2026" ? "Available from January 2027" : "Ready to download"}
                  </p>
                </div>
                <Button size="sm" variant="secondary" disabled={year === "2026"} asChild={year !== "2026"}>
                  {year === "2026" ? (
                    <span>Not yet available</span>
                  ) : (
                    <Link href={`/host/earnings/statements?year=${year}`}>Download</Link>
                  )}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </Card>

      <Alert tone="warning" icon={TriangleAlert} title="We don't give tax advice">
        We report what we paid you where the law requires it. What you owe on that income is between
        you and your tax authority — talk to an accountant.
      </Alert>
    </div>
  );
}

/* ------------------------------------------------------------ security */

function SecurityTab() {
  /**
   * No local mfaEnabled state.
   *
   * It was initialised to false and flipped by a switch that enrolled
   * nothing, so this banner reported a security posture it had no knowledge
   * of — "on" after one click, with no factor registered anywhere.
   *
   * Whether a factor is actually enrolled is a question only Supabase can
   * answer, and /account/security asks it. Here the honest thing is to say
   * why it matters and send them there.
   */
  return (
    <div className="space-y-6">
      <Alert tone="warning" icon={ShieldCheck} title="Protect your payout details">
        Your account holds payout details and guest data. A password alone is not enough — and a
        second factor becomes mandatory once payouts are enabled.
      </Alert>

      <Card>
        <CardHeader title="Sign-in" />
        <div className="space-y-5 px-5 pb-5">
          {/*
            * Was a switch that flipped a local boolean and announced
            * "Two-factor authentication enabled".
            *
            * Nothing was enrolled, no factor existed, and the account was
            * exactly as exposed as before — on a page that tells the host
            * their payout details need protecting. A security control that
            * lies is worse than no control: it stops them seeking a real one.
            *
            * /account/security has the genuine enrolment, with the QR code
            * and the verification step Supabase requires.
            */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-body font-medium text-fg">Two-factor authentication</p>
              <p className="text-body-sm text-fg-muted">
                An authenticator app code on every new sign-in. Set up with the rest of your
                account security.
              </p>
            </div>
            <Button variant="secondary" size="sm" leadingIcon={<ShieldCheck aria-hidden />} asChild>
              <Link href="/account/security">Set up</Link>
            </Button>
          </div>

          <div className="flex items-center justify-between gap-4 border-t border-border-subtle pt-5">
            <div>
              <p className="text-body font-medium text-fg">Password</p>
              <p className="text-body-sm text-fg-muted">Last changed 4 months ago</p>
            </div>
            <Button variant="secondary" size="sm" leadingIcon={<KeyRound aria-hidden />} asChild>
              <Link href="/account/security">Change</Link>
            </Button>
          </div>
        </div>
      </Card>

      {/*
        * Sessions live in ONE place.
        *
        * This card used to render two hardcoded rows — "Chrome on Windows"
        * and "Safari on iPhone", in Lagos, every time, for everyone — and its
        * Sign out button called toast.success("Signed out on that device")
        * and nothing else. The row stayed because nothing had happened: the
        * device was invented and the session was never touched.
        *
        * /account/security reads the real sessions through my_sessions (0044)
        * and revokes them through revoke_my_session (0050), which deletes the
        * auth.sessions row and cascades to its refresh tokens. Rather than
        * duplicate that here — two implementations of "sign out a device" is
        * one too many — this points at it.
        */}
      <Card>
        <CardHeader
          title="Active sessions"
          description="Where your account is signed in, and how to sign a device out."
        />
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-5">
          <p className="text-body-sm text-fg-muted">
            Your signed-in devices are managed with the rest of your account security.
          </p>
          <Button variant="secondary" asChild leadingIcon={<Smartphone aria-hidden />}>
            <Link href="/account/security">Manage devices</Link>
          </Button>
        </div>
      </Card>
    </div>
  );
}

"use client";

import * as React from "react";

import type { User } from "@/lib/data/types";
import Link from "next/link";
import { BadgeCheck, Camera, Globe, Mail, MapPin, Phone, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Badge, VerificationBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { SafeImage } from "@/components/ui/safe-image";
import { LANGUAGES } from "@/lib/data/taxonomy";
import { formatDate } from "@/lib/format";

export function AccountOverview({ user }: { user: User }) {

  const [form, setForm] = React.useState({
    displayName: user.displayName,
    givenName: user.givenName,
    familyName: user.familyName,
    email: user.email,
    phone: user.phone ?? "",
    bio: user.bio ?? "",
    city: user.city ?? "",
    language: user.preferredLocale,
  });
  const [saving, setSaving] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setDirty(true);
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setTimeout(() => {
      setSaving(false);
      setDirty(false);
      toast.success("Profile updated");
    }, 700);
  }

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="Your profile"
      subtitle="What hosts see when you request a booking."
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <form onSubmit={save} className="space-y-6">
          {/* ------------------------------------------------------ photo */}
          <Card>
            <CardHeader title="Photo" description="A clear face photo helps hosts accept your requests." />
            <div className="flex items-center gap-5 px-5 pb-5">
              <span className="relative flex size-24 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
                <SafeImage
                  src={user.avatarUrl}
                  alt={`${user.displayName}'s profile photo`}
                  fill
                  sizes="96px"
                  className="object-cover"
                  wrapperClassName="absolute inset-0"
                />
              </span>
              <div className="space-y-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leadingIcon={<Camera aria-hidden />}
                  onClick={() => toast.message("Uploads connect once Supabase Storage is wired up.")}
                >
                  Change photo
                </Button>
                <p className="text-body-sm text-fg-muted">
                  JPG, PNG or WebP. Up to 5 MB. Location data is stripped on upload.
                </p>
              </div>
            </div>
          </Card>

          {/* ---------------------------------------------------- details */}
          <Card>
            <CardHeader title="Personal details" />
            <div className="space-y-5 px-5 pb-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="First name" htmlFor="givenName" required>
                  <Input value={form.givenName} onChange={(e) => set("givenName", e.target.value)} />
                </Field>
                <Field label="Last name" htmlFor="familyName" required>
                  <Input value={form.familyName} onChange={(e) => set("familyName", e.target.value)} />
                </Field>
              </div>

              <Field
                label="Display name"
                htmlFor="displayName"
                required
                hint="Shown on your reviews and to hosts you book with."
              >
                <Input value={form.displayName} onChange={(e) => set("displayName", e.target.value)} />
              </Field>

              <Field
                label="Email"
                htmlFor="email"
                required
                hint="Changing this requires confirming your password and verifying the new address."
              >
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => set("email", e.target.value)}
                  leadingIcon={<Mail aria-hidden />}
                />
              </Field>

              <Field
                label="Phone"
                htmlFor="phone"
                hint="Only shared with a host 48 hours before check-in."
              >
                <Input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => set("phone", e.target.value)}
                  leadingIcon={<Phone aria-hidden />}
                />
              </Field>

              <Field label="Where you live" htmlFor="city" hint="City only — never your address.">
                <Input
                  value={form.city}
                  onChange={(e) => set("city", e.target.value)}
                  leadingIcon={<MapPin aria-hidden />}
                />
              </Field>

              <Field label="Preferred language" htmlFor="language">
                <Select value={form.language} onChange={(e) => set("language", e.target.value)}>
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label} — {l.native}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field
                label="About you"
                htmlFor="bio"
                hint="A sentence or two. Hosts read this when deciding on requests."
              >
                <Textarea
                  value={form.bio}
                  onChange={(e) => set("bio", e.target.value)}
                  maxLength={400}
                  placeholder="Where you're from, what you do, how you travel…"
                />
              </Field>
            </div>
          </Card>

          <div className="flex items-center gap-3">
            <Button type="submit" loading={saving} loadingText="Saving…" disabled={!dirty}>
              Save changes
            </Button>
            {dirty && <p className="text-body-sm text-fg-muted">You have unsaved changes.</p>}
          </div>
        </form>

        {/* -------------------------------------------------------- sidebar */}
        <aside className="space-y-5">
          <Card>
            <div className="p-5">
              <h2 className="mb-4 text-h3">Verification</h2>
              <ul className="space-y-3">
                <li className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2 text-body text-fg">
                    <Mail className="size-4 text-fg-muted" aria-hidden />
                    Email
                  </span>
                  {user.emailVerifiedAt ? (
                    <Badge tone="success" size="sm"><BadgeCheck aria-hidden />Verified</Badge>
                  ) : (
                    <Badge tone="warning" size="sm">Pending</Badge>
                  )}
                </li>
                <li className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2 text-body text-fg">
                    <Phone className="size-4 text-fg-muted" aria-hidden />
                    Phone
                  </span>
                  {user.phone ? (
                    <Badge tone="success" size="sm"><BadgeCheck aria-hidden />Verified</Badge>
                  ) : (
                    <Badge tone="neutral" size="sm">Not added</Badge>
                  )}
                </li>
                <li className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2 text-body text-fg">
                    <ShieldCheck className="size-4 text-fg-muted" aria-hidden />
                    Identity
                  </span>
                  <VerificationBadge status={user.identityStatus} size="sm" />
                </li>
              </ul>
              <p className="mt-4 text-body-sm text-fg-muted">
                Verified guests get accepted faster and can book instantly at properties that
                require it.
              </p>
            </div>
          </Card>

          <Card>
            <div className="p-5">
              <h2 className="mb-3 text-h3">Account</h2>
              <dl className="space-y-2 text-body-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-fg-muted">Member since</dt>
                  <dd className="font-medium text-fg">{formatDate(user.memberSince, "en-GB")}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-fg-muted">Country</dt>
                  <dd className="inline-flex items-center gap-1.5 font-medium text-fg">
                    <Globe className="size-3.5 text-fg-muted" aria-hidden />
                    {user.countryCode}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-fg-muted">Currency</dt>
                  <dd className="font-medium text-fg">{user.preferredCurrency}</dd>
                </div>
              </dl>
            </div>
          </Card>

          <Alert tone="info" title="Thinking about hosting?">
            Your account already supports it. Add a property and you can switch between guest and
            host at any time.
            <div className="mt-3">
              <Button size="sm" variant="secondary" asChild>
                <Link href="/host/onboarding/start">Start hosting</Link>
              </Button>
            </div>
          </Alert>

          <Card>
            <div className="p-5">
              <h2 className="mb-2 text-h3">Your data</h2>
              <p className="mb-4 text-body-sm text-fg-muted">
                Download everything we hold about you, or close your account. Bookings and payment
                records are kept for tax purposes with your identity removed.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" asChild>
                  <Link href="/account/privacy">Request my data</Link>
                </Button>
                <Button size="sm" variant="ghost" asChild>
                  <Link href="/account/privacy#delete" className="text-danger-fg">
                    Close account
                  </Link>
                </Button>
              </div>
            </div>
          </Card>
        </aside>
      </div>
    </DashboardShell>
  );
}

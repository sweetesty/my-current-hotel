"use client";

import * as React from "react";

import type { User } from "@/lib/data/types";
import Link from "next/link";
import { BadgeCheck, Camera, Globe, Mail, MapPin, Phone, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { AvatarUploader } from "@/components/account/avatar-uploader";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Badge, VerificationBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { SafeImage } from "@/components/ui/safe-image";
import { COUNTRIES, countryName, currencyForCountry } from "@/lib/countries";
import { LANGUAGES } from "@/lib/data/taxonomy";
import { CURRENCIES, formatDate } from "@/lib/format";
import { saveMyProfileAction } from "@/server/actions/profile";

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
    countryCode: user.countryCode ?? "",
    currency: user.preferredCurrency,
  });
  const [saving, setSaving] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [errors, setErrors] = React.useState<string | null>(null);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setDirty(true);
  }

  /**
   * Choosing a country suggests its currency.
   *
   * Suggests, not dictates — it only moves the currency if the guest has not
   * already chosen one themselves. Someone living in Lagos who prefers to see
   * prices in dollars should not have that undone by filling in their country.
   *
   * The country does NOT filter search. You can be in Nigeria and browse
   * Zanzibar; that is the whole point of the site.
   */
  const [currencyTouched, setCurrencyTouched] = React.useState(false);

  function setCountry(code: string) {
    setForm((f) => ({
      ...f,
      countryCode: code,
      currency: currencyTouched ? f.currency : currencyForCountry(code),
    }));
    setDirty(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors(null);

    const res = await saveMyProfileAction({
      displayName: form.displayName,
      givenName: form.givenName,
      familyName: form.familyName,
      phone: form.phone,
      bio: form.bio,
      city: form.city,
      countryCode: form.countryCode,
      preferredCurrency: form.currency,
      preferredLocale: form.language,
    });

    setSaving(false);

    if (!res.ok) {
      setErrors(res.error);
      toast.error(res.error);
      return;
    }

    setDirty(false);
    toast.success("Profile updated");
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
            {/*
              * A real upload. This button used to open a toast reading
              * "Uploads connect once Supabase Storage is wired up" — but the
              * avatars bucket, its four policies and profiles.avatar_path had
              * all existed for some time. Only the UI was missing, so every
              * account kept the default silhouette while the card above
              * explained that a clear face photo helps hosts accept requests.
              */}
            <div className="px-5 pb-5">
              <AvatarUploader
                initialUrl={user.avatarUrl}
                displayName={user.displayName}
                userId={user.id}
              />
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

              <Field
                label="Country"
                htmlFor="countryCode"
                hint="Sets the currency you see prices in. It never limits which places you can search."
              >
                <Select
                  id="countryCode"
                  value={form.countryCode}
                  onChange={(e) => setCountry(e.target.value)}
                >
                  <option value="">Select your country</option>
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field
                label="Currency"
                htmlFor="currency"
                hint="What prices are shown in. You are still charged in the currency the host lists in."
              >
                <Select
                  id="currency"
                  value={form.currency}
                  onChange={(e) => {
                    // Mark it chosen, so picking a country later leaves it alone.
                    setCurrencyTouched(true);
                    set("currency", e.target.value as typeof form.currency);
                  }}
                >
                  {Object.entries(CURRENCIES).map(([code, meta]) => (
                    <option key={code} value={code}>
                      {code} — {meta.name}
                    </option>
                  ))}
                </Select>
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
                  {/*
                    * Three states, not two. This read `user.phone ? Verified
                    * : "Not added"`, so typing any string into the field
                    * awarded a verification badge nobody had earned — and the
                    * badge is there precisely so a host can tell the
                    * difference.
                    */}
                  {!user.phone ? (
                    <Badge tone="neutral" size="sm">Not added</Badge>
                  ) : user.phoneVerifiedAt ? (
                    <Badge tone="success" size="sm"><BadgeCheck aria-hidden />Verified</Badge>
                  ) : (
                    <Badge tone="warning" size="sm">Unverified</Badge>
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
                  {/*
                   * countryName() rather than the raw code, which is null on
                   * every account — Google does not supply one and nothing
                   * asked until now. The row rendered as a lone globe icon
                   * with nothing beside it.
                   */}
                  <dd className="inline-flex items-center gap-1.5 font-medium text-fg">
                    <Globe className="size-3.5 text-fg-muted" aria-hidden />
                    {countryName(form.countryCode)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-fg-muted">Currency</dt>
                  <dd className="font-medium text-fg">{form.currency}</dd>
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

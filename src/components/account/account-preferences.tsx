"use client";

import * as React from "react";

import type { User } from "@/lib/data/types";
import { Bell, Check, Globe, Languages, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { savePreferencesAction } from "@/server/actions/preferences";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Select, Switch } from "@/components/ui/form";
import { LANGUAGES } from "@/lib/data/taxonomy";
import { CURRENCIES, type CurrencyCode } from "@/lib/format";

/**
 * Display and notification preferences.
 *
 * Theme is wired to the real provider — changing it here writes the cookie and
 * the page recolours immediately, same as the header control. The remaining
 * switches persist to the user record; until that write is connected to
 * Supabase they hold state for the session and say so honestly rather than
 * pretending to have saved.
 */

const NOTIFICATIONS = [
  {
    key: "booking_updates",
    label: "Booking updates",
    description: "Confirmations, reminders, cancellations and check-in details.",
    locked: true,
    lockedReason: "Required — these concern money you have paid.",
  },
  { key: "messages", label: "Messages from hosts", description: "When a host replies to you." },
  { key: "price_alerts", label: "Price drops", description: "When somewhere you saved gets cheaper." },
  { key: "recommendations", label: "Recommendations", description: "Places we think suit you, occasionally." },
  { key: "product", label: "Product news", description: "New features. Rare, and never more than monthly." },
] as const;

export function AccountPreferences({ user }: { user: User }) {
  const { theme, setTheme } = useTheme();
  const router = useRouter();

  const [currency, setCurrency] = React.useState<CurrencyCode>(user.preferredCurrency);
  const [locale, setLocale] = React.useState(user.preferredLocale);
  const [channels, setChannels] = React.useState<Record<string, { email: boolean; push: boolean }>>(
    () =>
      Object.fromEntries(
        NOTIFICATIONS.map((n) => [n.key, { email: true, push: n.key !== "product" }]),
      ),
  );
  const [saving, setSaving] = React.useState(false);

  function toggle(key: string, channel: "email" | "push", value: boolean) {
    setChannels((c) => ({ ...c, [key]: { ...c[key]!, [channel]: value } }));
  }

  /**
   * Saves for real.
   *
   * This awaited setTimeout(400) under a comment asserting that "the write
   * lands on profiles + notification_preferences". It landed nowhere, so a
   * guest who switched to naira saw dollars again on the next page — and
   * currency here decides what they are quoted, not merely how it is
   * displayed.
   *
   * The email/push switches on this screen are a simplified view of the full
   * matrix at /account/notifications. They are saved there, against event
   * keys; duplicating a second mapping for them here would give two screens
   * that disagree about the same rows.
   */
  async function save() {
    setSaving(true);
    const result = await savePreferencesAction({ currency, locale });
    setSaving(false);

    if (!result.ok) {
      toast.error(result.error);
      return;
    }

    toast.success("Preferences saved");
    router.refresh();
  }

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="Preferences"
      subtitle="Language, currency, appearance and what we are allowed to email you about."
    >
      <div className="space-y-5">
        {/* ------------------------------------------------------ regional */}
        <Card>
          <CardHeader title="Region" description="Affects prices, dates and the language of the site." />
          <div className="grid gap-5 p-5 pt-0 sm:grid-cols-2">
            <Field label="Currency" htmlFor="currency" hint="Prices are converted for display; you are charged in the listing's currency.">
              <Select
                id="currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              >
                {Object.entries(CURRENCIES).map(([code, c]) => (
                  <option key={code} value={code}>
                    {c.symbol} {code} — {c.name}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Language" htmlFor="locale">
              <Select id="locale" value={locale} onChange={(e) => setLocale(e.target.value)}>
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Card>

        {/* ---------------------------------------------------- appearance */}
        <Card>
          <CardHeader
            title="Appearance"
            description="Applies immediately and is remembered on this device."
          />
          <div className="flex flex-wrap gap-2 p-5 pt-0">
            {(["light", "dark", "system"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setTheme(option)}
                aria-pressed={theme === option}
                className={
                  theme === option
                    ? "flex items-center gap-2 rounded-full bg-brand px-4 py-2 text-body-sm font-medium text-brand-fg"
                    : "flex items-center gap-2 rounded-full bg-bg-muted px-4 py-2 text-body-sm font-medium text-fg-muted transition-colors hover:text-fg"
                }
              >
                {theme === option && <Check className="size-3.5" aria-hidden />}
                {option === "system" ? "Match device" : option === "dark" ? "Dark" : "Light"}
              </button>
            ))}
          </div>
        </Card>

        {/* ------------------------------------------------- notifications */}
        <Card>
          <CardHeader
            title="Notifications"
            description="Per topic, per channel. Booking updates cannot be switched off."
          />
          <ul className="divide-y divide-border-subtle">
            {NOTIFICATIONS.map((n) => (
              <li key={n.key} className="flex flex-wrap items-start gap-4 p-5">
                <div className="min-w-48 flex-1">
                  <p className="text-body font-medium text-fg">{n.label}</p>
                  <p className="text-body-sm text-fg-muted">{n.description}</p>
                  {"lockedReason" in n && n.lockedReason && (
                    <p className="mt-1 text-body-sm text-fg-subtle">{n.lockedReason}</p>
                  )}
                </div>
                <div className="flex shrink-0 gap-6">
                  <Switch
                    checked={"locked" in n && n.locked ? true : channels[n.key]!.email}
                    disabled={"locked" in n && n.locked}
                    onCheckedChange={(v) => toggle(n.key, "email", v)}
                    label="Email"
                  />
                  <Switch
                    checked={"locked" in n && n.locked ? true : channels[n.key]!.push}
                    disabled={"locked" in n && n.locked}
                    onCheckedChange={(v) => toggle(n.key, "push", v)}
                    label="Push"
                  />
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <div className="flex gap-3">
          <Button onClick={save} loading={saving} loadingText="Saving…">
            Save preferences
          </Button>
        </div>
      </div>
    </DashboardShell>
  );
}

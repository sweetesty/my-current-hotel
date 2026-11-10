"use client";

import * as React from "react";

import type { User } from "@/lib/data/types";
import Link from "next/link";
import { KeyRound, LogOut, Monitor, ShieldCheck, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import { MfaEnrol } from "@/components/auth/mfa-enrol";
import { createClient } from "@/lib/supabase/client";
import { formatRelativeTime } from "@/lib/format";

/**
 * Login and security.
 *
 * Password change and global sign-out are real — they call Supabase Auth.
 * MFA enrolment opens the real enrol flow. Session listing is read-only
 * because Supabase does not expose per-device sessions to the client; signing
 * out everywhere is the control that actually exists, so that is what is
 * offered rather than a per-row revoke button that could not work.
 */

const PasswordSchema = z
  .object({
    next: z
      .string()
      .min(12, "Use at least 12 characters")
      .regex(/[a-z]/, "Include a lowercase letter")
      .regex(/[A-Z]/, "Include an uppercase letter")
      .regex(/\d/, "Include a number")
      .regex(/[^A-Za-z0-9]/, "Include a symbol"),
    confirm: z.string(),
  })
  .refine((v) => v.next === v.confirm, {
    message: "Those do not match",
    path: ["confirm"],
  });

export function AccountSecurity({ user }: { user: User }) {

  const [form, setForm] = React.useState({ next: "", confirm: "" });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    const parsed = PasswordSchema.safeParse(form);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setSaving(true);

    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password: parsed.data.next });
    setSaving(false);

    if (error) {
      setErrors({ next: error.message });
      return;
    }
    setForm({ next: "", confirm: "" });
    toast.success("Password changed", {
      description: "Other devices stay signed in. Sign out everywhere if that is not what you want.",
    });
  }

  async function signOutEverywhere() {
    setSigningOut(true);
    const supabase = createClient();
    // scope "global" revokes the refresh token server-side, so every device is
    // signed out — not just this browser's cookie dropped.
    await supabase.auth.signOut({ scope: "global" });
    window.location.href = "/sign-in";
  }

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="Login and security"
      subtitle="Your password, second factor and active sessions."
    >
      <div className="space-y-5">
        {/* -------------------------------------------------------- password */}
        <Card>
          <CardHeader
            title="Password"
            description="At least 12 characters, with mixed case, a number and a symbol."
          />
          <form onSubmit={changePassword} className="space-y-5 p-5 pt-0" noValidate>
            <Field label="New password" htmlFor="next" required error={errors.next}>
              <Input
                id="next"
                type="password"
                autoComplete="new-password"
                value={form.next}
                onChange={(e) => setForm((f) => ({ ...f, next: e.target.value }))}
              />
            </Field>
            <Field label="Confirm new password" htmlFor="confirm" required error={errors.confirm}>
              <Input
                id="confirm"
                type="password"
                autoComplete="new-password"
                value={form.confirm}
                onChange={(e) => setForm((f) => ({ ...f, confirm: e.target.value }))}
              />
            </Field>
            <Button type="submit" loading={saving} loadingText="Updating…" leadingIcon={<KeyRound aria-hidden />}>
              Change password
            </Button>
          </form>
        </Card>

        {/* ------------------------------------------------------------- mfa */}
        <MfaEnrol />

        {/* -------------------------------------------------------- sessions */}
        <Card>
          <CardHeader title="Active sessions" description="Where your account is currently signed in." />
          <ul className="divide-y divide-border-subtle">
            <li className="flex flex-wrap items-center gap-4 p-5">
              <Monitor className="size-4 shrink-0 text-fg-subtle" aria-hidden />
              <div className="min-w-40 flex-1">
                <p className="text-body-sm font-medium text-fg">This device</p>
                <p className="text-body-sm text-fg-subtle">
                  Active {formatRelativeTime(user.lastActiveAt)}
                </p>
              </div>
              <Badge tone="success" size="sm">Current</Badge>
            </li>
          </ul>
          <div className="border-t border-border-subtle p-5">
            <Alert tone="info" icon={ShieldCheck}>
              Signing out everywhere revokes every refresh token on the account, on every device,
              immediately. Use it if you think someone else has access.
            </Alert>
            <Button
              variant="secondary"
              className="mt-4 text-danger-fg"
              leadingIcon={<LogOut aria-hidden />}
              loading={signingOut}
              loadingText="Signing out…"
              onClick={signOutEverywhere}
            >
              Sign out everywhere
            </Button>
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}

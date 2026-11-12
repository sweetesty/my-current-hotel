"use client";

import * as React from "react";

import type { User } from "@/lib/data/types";
import type { ActiveSession } from "@/server/queries/sessions";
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
import { RecordThisDevice } from "@/components/account/record-this-device";
import { useRouter } from "next/navigation";

import { createClient } from "@/lib/supabase/client";
import { revokeSessionAction } from "@/server/actions/sessions";
import { formatRelativeTime } from "@/lib/format";

/**
 * Login and security.
 *
 * Password change and global sign-out are real — they call Supabase Auth.
 * MFA enrolment opens the real enrol flow.
 *
 * Session listing is real, and so is acting on it.
 *
 * The note that used to sit here said Supabase "does not expose per-device
 * sessions to the client", and concluded that signing out everywhere was the
 * only control that could exist. The observation was true — auth.sessions is
 * not reachable through PostgREST, and GoTrue has no per-session revoke — but
 * the conclusion was wrong. public.my_sessions (0044) reads them on the
 * caller's behalf, and public.revoke_my_session (0050) ends one by deleting
 * its row, which cascades to the refresh tokens.
 *
 * One honest caveat, carried into the toast rather than hidden: an access
 * token already issued is a self-contained JWT and stays valid until it
 * lapses. A revoked device can therefore keep working for up to an hour
 * before it fails to refresh.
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

export function AccountSecurity({
  user,
  sessions,
  mfaRequiredFor,
}: {
  user: User;
  /** Resolved on the server — see getMySessions and 0044. */
  sessions: ActiveSession[];
  /**
   * Set when requireAdmin() sent them here to enrol a second factor.
   *
   * Without it the redirect is indistinguishable from a broken link: you tap
   * "Admin console" and get "Login and security" with no explanation.
   */
  mfaRequiredFor?: "admin";
}) {

  const [form, setForm] = React.useState({ next: "", confirm: "" });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [revoking, setRevoking] = React.useState<string | null>(null);
  const router = useRouter();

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

  /**
   * End one device.
   *
   * No confirmation dialogue. Signing a device out is reversible by signing
   * in again, and the person most likely to click it is someone who has just
   * seen a session they do not recognise — a modal between them and that is
   * friction in exactly the wrong place.
   */
  async function revoke(sessionId: string, device: string) {
    setRevoking(sessionId);
    const res = await revokeSessionAction({ sessionId });
    setRevoking(null);

    if (!res.ok) {
      toast.error(res.error);
      return;
    }

    toast.success(`${device} signed out`, {
      description:
        "It can no longer refresh. If it is mid-session it may stay open for up to an hour before it is locked out.",
    });
    router.refresh();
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
        {mfaRequiredFor === "admin" && (
          <Alert
            tone="warning"
            icon={ShieldCheck}
            title="Set up two-factor authentication to open the admin console"
          >
            An admin account can refund money, suspend people and change what the platform
            charges, so it needs a second factor. Enrol below and the admin console opens
            normally — you were sent here rather than to a refusal because this is something
            you can fix in about a minute.
          </Alert>
        )}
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
        {/*
          * Back to where they were headed.
          *
          * Somebody sent here by requireAdmin() wanted the admin console.
          * Leaving them on a settings page after they enrol makes them find
          * their own way back, having been redirected against their will in
          * the first place.
          */}
        <MfaEnrol
          onEnrolled={
            mfaRequiredFor === "admin" ? () => router.push("/admin") : undefined
          }
        />

        {/* -------------------------------------------------------- sessions */}
        <Card>
          <CardHeader title="Active sessions" description="Where your account is currently signed in." />
          {/*
           * Real sessions, from auth.sessions via public.my_sessions (0044).
           *
           * This was a single hardcoded row reading "This device / Active —",
           * which answered none of the questions the card exists for: what
           * device is this, and is anybody else signed in? The device string
           * and IP were recorded by GoTrue all along; the auth schema simply
           * is not reachable from PostgREST without the function.
           */}
          {/*
            * Backfills the label for the session being used right now.
            *
            * 0048 records it at sign-in, which cannot help a session that
            * already exists — and existing sessions are the entire subject of
            * this card. Fires only when the server says this one has no
            * recorded label, so the usual case costs nothing.
            */}
          <RecordThisDevice
            needsRecording={sessions.some((s) => s.isCurrent && !s.deviceRecorded)}
          />

          <ul className="divide-y divide-border-subtle">
            {sessions.length === 0 ? (
              <li className="p-5 text-body-sm text-fg-subtle">
                No active sessions to show.
              </li>
            ) : (
              sessions.map((s) => {
                // A phone and a laptop should not carry the same icon.
                const Icon = /iPhone|Android|iPad/.test(s.device) ? Smartphone : Monitor;
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-4 p-5">
                    <Icon className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                    <div className="min-w-40 flex-1">
                      <p className="text-body-sm font-medium text-fg">{s.device}</p>
                      <p className="text-body-sm text-fg-subtle">
                        {s.ip ? `${s.ip} · ` : ""}
                        Active {formatRelativeTime(s.lastSeenAt)}
                      </p>
                    </div>
                    {s.isCurrent ? (
                      <Badge tone="success" size="sm">Current</Badge>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="text-danger-fg"
                        loading={revoking === s.id}
                        loadingText="Signing out…"
                        onClick={() => revoke(s.id, s.device)}
                      >
                        Sign out
                      </Button>
                    )}
                  </li>
                );
              })
            )}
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

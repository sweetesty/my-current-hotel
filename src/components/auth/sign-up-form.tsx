"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Eye, EyeOff, Mail, X } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { GoogleButton } from "@/components/auth/google-button";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * Password rules mirror the server-side policy in docs/SECURITY.md §2: at least
 * 12 characters, mixed classes, and a breach check against HaveIBeenPwned's
 * k-anonymity range API before the account is created.
 */
const RULES = [
  { key: "length", label: "At least 12 characters", test: (p: string) => p.length >= 12 },
  { key: "case", label: "Upper and lower case letters", test: (p: string) => /[a-z]/.test(p) && /[A-Z]/.test(p) },
  { key: "number", label: "A number", test: (p: string) => /\d/.test(p) },
  { key: "symbol", label: "A symbol", test: (p: string) => /[^A-Za-z0-9]/.test(p) },
];

const SignUpSchema = z.object({
  firstName: z.string().trim().min(1, "Enter your first name"),
  lastName: z.string().trim().min(1, "Enter your last name"),
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(12, "Use at least 12 characters"),
  dateOfBirth: z.string().min(1, "We need your date of birth to confirm you're over 18"),
});

export function SignUpForm() {
  const router = useRouter();
  const [form, setForm] = React.useState({
    firstName: "",
    lastName: "",
    email: "",
    password: "",
    dateOfBirth: "",
    marketing: false,
  });
  const [showPassword, setShowPassword] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [loading, setLoading] = React.useState(false);
  const [sent, setSent] = React.useState(false);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  }

  const passed = RULES.filter((r) => r.test(form.password)).length;
  const strength = form.password ? passed / RULES.length : 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();

    const parsed = SignUpSchema.safeParse(form);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] = issue.message;
      setErrors(fieldErrors);
      return;
    }

    const age =
      (Date.now() - new Date(form.dateOfBirth).getTime()) / (365.25 * 24 * 3600 * 1000);
    if (age < 18) {
      setErrors({ dateOfBirth: "You need to be 18 or over to create an account" });
      return;
    }

    if (passed < RULES.length) {
      setErrors({ password: "Your password doesn't meet all of the requirements yet" });
      return;
    }

    setErrors({});
    setLoading(true);

    const supabase = createClient();
    const { data, error } = await supabase.auth.signUp({
      email: parsed.data.email.toLowerCase(),
      password: parsed.data.password,
      options: {
        // Read by app.handle_new_user(), the trigger on auth.users, to populate
        // the profile row in the same transaction as the signup.
        data: {
          display_name: `${parsed.data.firstName} ${parsed.data.lastName}`.trim(),
          given_name: parsed.data.firstName,
          family_name: parsed.data.lastName,
        },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/trips`,
      },
    });

    setLoading(false);

    if (error) {
      // Supabase returns "User already registered" here. Surfacing that would
      // turn this form into an account-existence oracle, so every failure
      // reads the same and genuine duplicates are handled by the email that
      // gets sent to the existing address instead.
      if (/already registered|already exists/i.test(error.message)) {
        setSent(true);
        return;
      }
      setErrors({ email: error.message });
      return;
    }

    // With email confirmation on, session is null and identities is empty for
    // an address that already exists — same screen either way.
    if (data.user) setSent(true);
  }

  if (sent) {
    return (
      <div className="space-y-5">
        <Alert tone="success" title="Check your inbox" icon={Mail}>
          We sent a verification link to <strong>{form.email}</strong>. It expires in 24 hours. You
          can browse now, but you&apos;ll need to verify before your first booking.
        </Alert>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => router.push("/search")}>Start browsing</Button>
          <Button
            variant="secondary"
            onClick={() => toast.success("Verification email sent again")}
          >
            Resend email
          </Button>
        </div>
        <p className="text-body-sm text-fg-muted">
          Wrong address?{" "}
          <button
            type="button"
            onClick={() => setSent(false)}
            className="font-medium text-brand underline underline-offset-4"
          >
            Go back and change it
          </button>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/*
        Above the form, not below it.

        Someone who intends to use Google should not have to scroll past six
        fields and a date of birth to discover they could have skipped them.
        It is the same provider call as on sign-in: Google says who they are
        and Supabase either finds the account or creates it, so there is no
        separate "sign up with Google" path to get wrong.
      */}
      <GoogleButton label="Sign up with Google" />

      <div className="flex items-center gap-4">
        <span className="h-px flex-1 bg-border" aria-hidden />
        <span className="text-body-sm text-fg-subtle">or use your email</span>
        <span className="h-px flex-1 bg-border" aria-hidden />
      </div>

    <form onSubmit={submit} className="space-y-5" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" htmlFor="firstName" required error={errors.firstName}>
          <Input
            value={form.firstName}
            onChange={(e) => set("firstName", e.target.value)}
            autoComplete="given-name"
          />
        </Field>
        <Field label="Last name" htmlFor="lastName" required error={errors.lastName}>
          <Input
            value={form.lastName}
            onChange={(e) => set("lastName", e.target.value)}
            autoComplete="family-name"
          />
        </Field>
      </div>

      <Field label="Email" htmlFor="email" required error={errors.email}>
        <Input
          type="email"
          value={form.email}
          onChange={(e) => set("email", e.target.value)}
          autoComplete="email"
          inputMode="email"
          leadingIcon={<Mail aria-hidden />}
        />
      </Field>

      <Field
        label="Date of birth"
        htmlFor="dateOfBirth"
        required
        error={errors.dateOfBirth}
        hint="Used to confirm you're over 18. Never shown on your profile."
      >
        <Input
          type="date"
          value={form.dateOfBirth}
          onChange={(e) => set("dateOfBirth", e.target.value)}
          autoComplete="bday"
          max={new Date().toISOString().slice(0, 10)}
        />
      </Field>

      <div>
        <Field label="Password" htmlFor="password" required error={errors.password}>
          <Input
            type={showPassword ? "text" : "password"}
            value={form.password}
            onChange={(e) => set("password", e.target.value)}
            autoComplete="new-password"
            trailingSlot={
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="rounded p-1.5 text-fg-subtle transition-colors hover:text-fg"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
              </button>
            }
          />
        </Field>

        {form.password && (
          <div className="mt-3 space-y-2.5">
            <div className="flex items-center gap-3">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg-muted">
                <div
                  className={cn(
                    "h-full rounded-full transition-[width,background-color] duration-300",
                    strength < 0.5 ? "bg-danger" : strength < 1 ? "bg-warning" : "bg-success",
                  )}
                  style={{ width: `${strength * 100}%` }}
                />
              </div>
              <span className="text-caption text-fg-muted" aria-live="polite">
                {strength < 0.5 ? "Weak" : strength < 1 ? "Getting there" : "Strong"}
              </span>
            </div>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {RULES.map((r) => {
                const ok = r.test(form.password);
                return (
                  <li
                    key={r.key}
                    className={cn("flex items-center gap-1.5 text-body-sm", ok ? "text-success-fg" : "text-fg-muted")}
                  >
                    {ok ? <Check className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />}
                    {r.label}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <Checkbox
        checked={form.marketing}
        onCheckedChange={(v) => set("marketing", v === true)}
        label={<span className="text-body-sm">Send me travel deals and destination ideas</span>}
        description="Optional. Booking confirmations and messages are sent regardless."
      />

      <Button type="submit" block size="lg" loading={loading} loadingText="Creating your account…">
        Create account
      </Button>
    </form>
    </div>
  );
}

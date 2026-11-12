"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Mail, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { GoogleButton } from "@/components/auth/google-button";
import { createClient } from "@/lib/supabase/client";

const SignInSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

/**
 * Where to land when no ?next= was supplied. Highest privilege wins, because
 * someone with an admin role signing in from the front page almost always
 * wants the console.
 */
function landingFor(roles: string[]): string {
  if (roles.some((r) => r.startsWith("admin_"))) return "/admin";
  if (roles.includes("host")) return "/host";
  /**
   * A guest lands on the home page, not on Trips.
   *
   * Trips was the default and it is the worst possible first screen for a new
   * account: somebody finishes signing up and is shown "Nothing booked yet" —
   * an empty state reporting the obvious, on a site they have not seen yet.
   * The home page is where the search is, which is what they came for. A
   * returning guest with bookings still reaches Trips in one tap, and any
   * genuine ?next= still wins over this.
   */
  return "/";
}

export function SignInForm({ next }: { next?: string }) {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [remember, setRemember] = React.useState(true);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  /** Set when a verified authenticator is waiting for a code. */
  const [secondFactor, setSecondFactor] = React.useState<{ factorId: string } | null>(null);
  const [code, setCode] = React.useState("");

  /** Everything after authentication is complete, from either path. */
  async function finish() {
    const supabase = createClient();

    const roles = await supabase
      .from("user_roles")
      .select("role")
      .is("revoked_at", null)
      .then((r) => (r.data ?? []).map((row) => row.role as string));

    router.push(next ?? landingFor(roles));
    router.refresh();
  }

  /**
   * The code step.
   *
   * challenge() opens an attempt against the enrolled factor and verify()
   * settles it; only then does the session reach aal2, which is what every
   * admin screen checks.
   */
  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    if (!secondFactor) return;

    setFormError(null);
    setLoading(true);

    const supabase = createClient();

    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
      factorId: secondFactor.factorId,
    });

    if (challengeError || !challenge) {
      setLoading(false);
      setFormError(challengeError?.message ?? "Could not start verification.");
      return;
    }

    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId: secondFactor.factorId,
      challengeId: challenge.id,
      code: code.trim(),
    });

    setLoading(false);

    if (verifyError) {
      // Usually a mistyped digit or a drifting device clock, not a wrong
      // account — saying which saves a pointless password reset.
      setFormError(
        "That code was not accepted. Check your device clock is correct and enter the current code.",
      );
      return;
    }

    toast.success("Signed in");
    await finish();
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const parsed = SignInSchema.safeParse({ email, password });
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] = issue.message;
      setErrors(fieldErrors);
      return;
    }
    setErrors({});
    setLoading(true);

    const supabase = createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email.toLowerCase(),
      password: parsed.data.password,
    });

    if (error || !data.session) {
      setLoading(false);
      /**
       * Generic about the ACCOUNT, specific about the likely cause.
       *
       * Someone who signed up with Google has no password at all, so this
       * attempt can never succeed — and "that email and password don't match
       * an account" sends them round the reset-password loop, where setting a
       * password on an OAuth identity is its own confusing detour.
       *
       * The hint is shown on EVERY failure, never conditionally. Checking
       * whether this particular address uses Google and saying so would be
       * more helpful and would also answer "does this person have an account
       * here, and how do they sign in" to anyone who asks — which is the
       * account enumeration the generic message exists to prevent.
       */
      setFormError(
        "That email and password don't match an account. If you signed up with Google, use Continue with Google instead — those accounts have no password.",
      );
      return;
    }

    // A suspended account authenticates successfully — Supabase has no concept
    // of our account_status — so the check belongs here. RLS would block the
    // data anyway, but bouncing now gives a readable reason instead of a
    // dashboard full of empty states.
    const claims = data.session.user.app_metadata as Record<string, unknown>;
    const status = (data.session.user as { account_status?: string }).account_status
      ?? (claims.account_status as string | undefined);
    if (status && status !== "active") {
      await supabase.auth.signOut();
      setLoading(false);
      setFormError("This account is suspended. Contact support to restore access.");
      return;
    }

    /**
     * A second factor, if this account has one.
     *
     * There was NO step here at all, and that was a lockout. Enrolling an
     * authenticator left the account able to sign in only to aal1, while
     * requireAdmin() demands aal2 — so an admin who turned on 2FA was
     * redirected to /account/security to enrol a factor they already had,
     * every single time, with no way out. Turning on the protection removed
     * your own access permanently.
     *
     * getAuthenticatorAssuranceLevel() reports what the session HAS and what
     * it SHOULD have; a gap between them means a verified factor is waiting
     * for a code.
     */
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

    if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      const totp = factors?.totp?.find((f) => f.status === "verified");

      if (totp) {
        setLoading(false);
        // Hand over to the code step; the session stays at aal1 until a code
        // is accepted, and every admin screen keeps refusing it until then.
        setSecondFactor({ factorId: totp.id });
        return;
      }
    }
    const profile = await supabase
      .from("profiles")
      .select("display_name")
      .eq("id", data.session.user.id)
      .maybeSingle();

    toast.success(`Signed in as ${profile.data?.display_name ?? parsed.data.email}`);

    /**
     * Shared with the code path, so both land the same way.
     *
     * finish() reads the roles and navigates, and the refresh() inside it is
     * what makes Server Components re-render against the new cookie —
     * without it the middleware bounces straight back to this page.
     */
    await finish();
  }

  if (secondFactor) {
    return (
      <form onSubmit={submitCode} className="space-y-5" noValidate>
        <Alert tone="info" title="Enter your authenticator code">
          Your password was accepted. This account has two-factor authentication, so it needs the
          six-digit code from your authenticator app to finish signing in.
        </Alert>

        {formError && (
          <Alert tone="danger" title="That did not work">
            {formError}
          </Alert>
        )}

        <Field label="Six-digit code" htmlFor="code" required>
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            placeholder="123456"
          />
        </Field>

        <Button type="submit" block loading={loading} loadingText="Checking…" disabled={code.length < 6}>
          Verify and sign in
        </Button>

        <Button
          type="button"
          variant="ghost"
          block
          onClick={() => {
            // Back to the start, signed out — leaving a half-authenticated
            // aal1 session lying around is how somebody ends up stuck on a
            // screen that refuses them everywhere.
            void createClient().auth.signOut();
            setSecondFactor(null);
            setCode("");
            setFormError(null);
          }}
        >
          Use a different account
        </Button>
      </form>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="space-y-5" noValidate>
        {formError && (
          <Alert tone="danger" title="Couldn't sign you in">
            {formError} You can{" "}
            <Link href="/forgot-password" className="font-medium underline underline-offset-4">
              reset your password
            </Link>
            .
          </Alert>
        )}

        <Field label="Email" htmlFor="email" required error={errors.email}>
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            inputMode="email"
            placeholder="you@example.com"
            leadingIcon={<Mail aria-hidden />}
          />
        </Field>

        <Field label="Password" htmlFor="password" required error={errors.password}>
          <Input
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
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

        <div className="flex items-center justify-between gap-4">
          <Checkbox
            checked={remember}
            onCheckedChange={(v) => setRemember(v === true)}
            label={<span className="text-body-sm">Keep me signed in</span>}
          />
          <Link
            href="/forgot-password"
            className="text-body-sm font-medium text-brand underline-offset-4 hover:underline"
          >
            Forgot password?
          </Link>
        </div>

        <Button type="submit" block size="lg" loading={loading} loadingText="Signing in…">
          Sign in
        </Button>
      </form>

      <div className="flex items-center gap-4">
        <span className="h-px flex-1 bg-border" aria-hidden />
        <span className="text-body-sm text-fg-subtle">or</span>
        <span className="h-px flex-1 bg-border" aria-hidden />
      </div>

      {/*
        Google only.

        Apple sign-in needs a paid Apple Developer account and a client secret
        that expires every six months, so the button is not shown rather than
        shown and broken — an auth button that errors costs more trust than a
        missing one.
      */}
      <GoogleButton next={next} />

      {/*
        A LINK, not a button that sends.
        
        It used to send on click and ask for the address afterwards, which
        stranded anyone who clicked it precisely because they could not
        remember their password. /sign-in/link is one field and nothing else.
      */}
      <Button variant="ghost" block asChild leadingIcon={<Wand2 aria-hidden />}>
        <Link href={`/sign-in/link${next ? `?next=${encodeURIComponent(next)}` : ""}`}>
          Email me a sign-in link instead
        </Link>
      </Button>

      {/*
       * The "Demo accounts" panel that used to sit here is gone.
       *
       * It listed three real, email-confirmed Supabase accounts by address —
       * one of them admin@demo, which holds admin_super. Printing that on a
       * public page reduces "find the administrator" to "guess one password".
       * It was also how somebody could click Guest, land in the seeded Adaeze
       * Okonkwo account, and reasonably conclude another person's details had
       * leaked into theirs.
       *
       * Removed outright rather than gated on NODE_ENV: a panel that must not
       * reach production is safest when it does not exist.
       */}
    </div>
  );
}

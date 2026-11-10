"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Mail, Shield, Wand2 } from "lucide-react";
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
 * The three seeded accounts, offered as one-click fills so reviewers can get in
 * fast. These are REAL Supabase users created by scripts/seed-users.mjs — the
 * email must match SEED_*_EMAIL in .env.local or the fill button logs in
 * nobody.
 */
const DEMO_LOGINS = [
  { key: "guest", label: "Guest", name: "Adaeze Nwosu", email: "guest@demo.mycurrenthotel.com" },
  { key: "host", label: "Host", name: "Tunde Bakare", email: "host@demo.mycurrenthotel.com" },
  { key: "admin", label: "Admin", name: "Emeka Okafor", email: "admin@demo.mycurrenthotel.com" },
] as const;

/**
 * Where to land when no ?next= was supplied. Highest privilege wins, because
 * someone with an admin role signing in from the front page almost always
 * wants the console.
 */
function landingFor(roles: string[]): string {
  if (roles.some((r) => r.startsWith("admin_"))) return "/admin";
  if (roles.includes("host")) return "/host";
  return "/trips";
}

export function SignInForm({
  next,
  /**
   * Supplied by the page in development only. See src/app/sign-in/page.tsx —
   * it is undefined in a production build, so the fill buttons degrade to
   * email-only rather than shipping a live credential in the bundle.
   */
  demoPassword,
}: {
  next?: string;
  demoPassword?: string;
}) {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [remember, setRemember] = React.useState(true);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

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
      // Deliberately generic: never reveal whether an address has an account.
      setFormError("That email and password don't match an account.");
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

    const roles = await supabase
      .from("user_roles")
      .select("role")
      .is("revoked_at", null)
      .then((r) => (r.data ?? []).map((row) => row.role as string));

    const profile = await supabase
      .from("profiles")
      .select("display_name")
      .eq("id", data.session.user.id)
      .maybeSingle();

    toast.success(`Signed in as ${profile.data?.display_name ?? parsed.data.email}`);

    // refresh() so Server Components re-render against the new cookie; push()
    // alone would navigate with the signed-out render still cached and the
    // middleware would bounce straight back to this page.
    router.push(next ?? landingFor(roles));
    router.refresh();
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

      {/* ------------------------------------------------------ demo logins */}
      <div className="rounded-lg border border-dashed border-border bg-bg-subtle p-4">
        <p className="mb-3 flex items-center gap-2 text-body-sm font-semibold text-fg">
          <Shield className="size-4 text-fg-muted" aria-hidden />
          Demo accounts
        </p>
        <p className="mb-3 text-body-sm text-fg-muted">
          {demoPassword ? (
            <>Real Supabase accounts created by <code className="rounded bg-bg-muted px-1 py-0.5 font-mono text-caption">npm run db:seed-users</code>. Clicking one fills both fields.</>
          ) : (
            <>Clicking one fills the email. The password is <code className="rounded bg-bg-muted px-1 py-0.5 font-mono text-caption">SEED_DEMO_PASSWORD</code> from <code className="rounded bg-bg-muted px-1 py-0.5 font-mono text-caption">.env.local</code> — never shipped to the browser.</>
          )}
        </p>
        <div className="grid gap-2 sm:grid-cols-3">
          {DEMO_LOGINS.map((d) => (
            <button
              key={d.key}
              type="button"
              onClick={() => {
                setEmail(d.email);
                // Filled in development, left blank in production — these are
                // real accounts on a real project, not placeholders.
                if (demoPassword) setPassword(demoPassword);
                setErrors({});
                setFormError(null);
              }}
              className="rounded-md border border-border bg-surface px-3 py-2 text-left transition-colors hover:border-border-strong hover:bg-bg-muted"
            >
              <span className="block text-body-sm font-semibold text-fg">{d.label}</span>
              <span className="block truncate text-caption text-fg-muted">{d.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

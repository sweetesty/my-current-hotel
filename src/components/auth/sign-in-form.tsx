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
  return "/trips";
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

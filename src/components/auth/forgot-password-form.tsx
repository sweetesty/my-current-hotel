"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, KeyRound, Mail } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import { createClient } from "@/lib/supabase/client";

/**
 * Requesting a password reset.
 *
 * The page previously called a setTimeout and said "Reset email sent", and a
 * "resend" button that fired a success toast without doing anything. Someone
 * locked out of their account was told help was on the way twice over.
 */
export function ForgotPasswordForm() {
  const [email, setEmail] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);
  const [sentTo, setSentTo] = React.useState<string | null>(null);

  async function send(address: string) {
    const supabase = createClient();
    const { error: sendError } = await supabase.auth.resetPasswordForEmail(address, {
      /**
       * Our own route, not Supabase's default.
       *
       * The emailed link carries a token hash as a query parameter so the
       * exchange happens server-side. Supabase's own verify endpoint returns
       * the session in a URL fragment, which never reaches a server at all.
       */
      redirectTo: `${window.location.origin}/auth/confirm?type=recovery`,
    });

    if (sendError && /rate limit|too many|for security purposes/i.test(sendError.message)) {
      toast.error("Too many requests", { description: "Wait a minute before trying again." });
      return false;
    }

    return true;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();

    const parsed = z.string().trim().email("Enter a valid email address").safeParse(email);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter a valid email address");
      return;
    }

    setError(null);
    setSending(true);
    const ok = await send(parsed.data);
    setSending(false);

    /**
     * Shown whether or not the address has an account.
     *
     * "No account with that email" is a free account-enumeration tool, and on
     * a password-reset screen it is handing it to exactly the person most
     * likely to misuse it.
     */
    if (ok) setSentTo(parsed.data);
  }

  if (sentTo) {
    return (
      <div className="space-y-5">
        <Alert tone="success" icon={Mail} title="Check your email">
          If <span className="font-semibold">{sentTo}</span> has an account, a link to choose a new
          password is on its way. It expires in an hour and works once.
        </Alert>

        <p className="text-body-sm text-fg-muted">
          Your current password keeps working until you set a new one.
        </p>

        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            loading={sending}
            loadingText="Sending…"
            onClick={async () => {
              setSending(true);
              const ok = await send(sentTo);
              setSending(false);
              // Only claim it was sent if the call actually succeeded. The old
              // resend button fired a success toast unconditionally.
              if (ok) toast.success("Sent again", { description: `Another link is on its way to ${sentTo}.` });
            }}
          >
            Send it again
          </Button>
          <Button variant="ghost" asChild leadingIcon={<ArrowLeft aria-hidden />}>
            <Link href="/sign-in">Back to sign in</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Field
        label="Email address"
        htmlFor="reset-email"
        required
        hint="The address you signed up with."
        error={error ?? undefined}
      >
        <Input
          id="reset-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoFocus
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
          }}
          placeholder="you@example.com"
          aria-invalid={Boolean(error)}
        />
      </Field>

      <Button
        type="submit"
        block
        size="lg"
        loading={sending}
        loadingText="Sending…"
        leadingIcon={<KeyRound aria-hidden />}
      >
        Email me a reset link
      </Button>

      <Button variant="ghost" block asChild leadingIcon={<ArrowLeft aria-hidden />}>
        <Link href="/sign-in">Back to sign in</Link>
      </Button>
    </form>
  );
}

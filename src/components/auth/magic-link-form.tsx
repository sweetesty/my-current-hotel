"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Mail, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import { createClient } from "@/lib/supabase/client";

/**
 * Sign in with an emailed link, on its own page.
 *
 * Previously this lived as a button under the password form, which asked for
 * the address AFTER the click — someone who chose "email me a link" because
 * they had forgotten their password was told to go and fill in a field above.
 * One screen, one field, no password box to distract from it.
 */
export function MagicLinkForm({ next }: { next?: string }) {
  const [email, setEmail] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);
  const [sentTo, setSentTo] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();

    const parsed = z.string().trim().email("Enter a valid email address").safeParse(email);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter a valid email address");
      return;
    }

    setError(null);
    setSending(true);

    const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "";
    const supabase = createClient();
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email: parsed.data,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/confirm${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ""}`,
        /**
         * No implicit signup.
         *
         * Left at its default, typing any address here would CREATE an account
         * for it — turning a sign-in screen into an account-creation endpoint
         * for addresses the visitor does not own.
         */
        shouldCreateUser: false,
      },
    });

    setSending(false);

    if (sendError && /rate limit|too many|for security purposes/i.test(sendError.message)) {
      toast.error("Too many requests", {
        description: "Wait a minute before asking for another link.",
      });
      return;
    }

    /**
     * Every other outcome shows the SAME confirmation, including "no such
     * account".
     *
     * Reporting "we couldn't find that address" would turn this form into a
     * tool for discovering who has an account here — one address at a time,
     * for free. The person who genuinely owns the address finds out either
     * way, by whether a link arrives.
     */
    setSentTo(parsed.data);
  }

  if (sentTo) {
    return (
      <div className="space-y-5">
        <Alert tone="success" icon={Mail} title="Check your email">
          If <span className="font-semibold">{sentTo}</span> has an account, a sign-in link is on
          its way. It expires in an hour and works once.
        </Alert>

        <p className="text-body-sm text-fg-muted">
          Nothing after a minute or two? Check your spam folder, and make sure the address above is
          the one you signed up with.
        </p>

        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            onClick={() => {
              setSentTo(null);
              setEmail("");
            }}
          >
            Use a different address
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
        htmlFor="magic-email"
        required
        hint="We'll send a link that signs you in — no password needed."
        error={error ?? undefined}
      >
        <Input
          id="magic-email"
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
        leadingIcon={<Wand2 aria-hidden />}
      >
        Email me a sign-in link
      </Button>

      <Button variant="ghost" block asChild leadingIcon={<ArrowLeft aria-hidden />}>
        <Link href="/sign-in">Sign in with a password instead</Link>
      </Button>
    </form>
  );
}

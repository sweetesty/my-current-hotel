"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ShieldCheck, Smartphone } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import { createClient } from "@/lib/supabase/client";

/**
 * TOTP enrolment.
 *
 * Deliberately authenticator-app only, never SMS. SIM swap is the attack this
 * is meant to stop, and SMS does not stop it — offering it would be security
 * theatre on the highest-value credential the platform has.
 *
 * Enrolment is a three-step handshake with Supabase:
 *   enroll()   → returns a factor id and a QR code
 *   challenge()→ opens a verification attempt against that factor
 *   verify()   → confirms the user can actually produce a code
 *
 * The factor is UNVERIFIED until the third step. Someone who scans the QR but
 * never enters a code has not enrolled — which is the correct outcome, because
 * otherwise a mis-scanned code would lock them out of their own account.
 */

type Stage =
  | { name: "idle" }
  | { name: "enrolling" }
  | { name: "scan"; factorId: string; qr: string; secret: string }
  | { name: "done" };

export function MfaEnrol({ onEnrolled }: { onEnrolled?: () => void }) {
  const router = useRouter();
  const [stage, setStage] = React.useState<Stage>({ name: "idle" });
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [verifying, setVerifying] = React.useState(false);
  const [copied, setCopied] = React.useState(false);

  async function begin() {
    setError(null);
    setStage({ name: "enrolling" });

    const supabase = createClient();
    const { data, error: enrolError } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `Authenticator (${new Date().toISOString().slice(0, 10)})`,
    });

    if (enrolError || !data) {
      // A previous half-finished attempt leaves an unverified factor behind,
      // and Supabase refuses a second enrolment while it exists. Clearing it
      // is safe precisely because it was never verified.
      if (/already exists/i.test(enrolError?.message ?? "")) {
        const { data: list } = await supabase.auth.mfa.listFactors();
        const stale = list?.all?.find((f) => f.status === "unverified");
        if (stale) {
          await supabase.auth.mfa.unenroll({ factorId: stale.id });
          return begin();
        }
      }
      setError(enrolError?.message ?? "Could not start enrolment.");
      setStage({ name: "idle" });
      return;
    }

    setStage({
      name: "scan",
      factorId: data.id,
      qr: data.totp.qr_code,
      secret: data.totp.secret,
    });
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (stage.name !== "scan") return;

    setError(null);
    setVerifying(true);

    const supabase = createClient();

    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
      factorId: stage.factorId,
    });

    if (challengeError || !challenge) {
      setVerifying(false);
      setError(challengeError?.message ?? "Could not start verification.");
      return;
    }

    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId: stage.factorId,
      challengeId: challenge.id,
      code: code.trim(),
    });

    setVerifying(false);

    if (verifyError) {
      // Almost always a clock-drift or a mistyped digit, so say which rather
      // than returning the raw provider message.
      setError("That code was not accepted. Check your device's clock is correct and try the current code.");
      return;
    }

    setStage({ name: "done" });
    toast.success("Two-factor authentication enabled");
    onEnrolled?.();
    // The session's assurance level changes on verification, so the server
    // needs to re-render against it.
    router.refresh();
  }

  if (stage.name === "done") {
    return (
      <Alert tone="success" icon={ShieldCheck} title="Two-factor authentication is on">
        You will be asked for a code from your authenticator the next time you sign in. If you lose
        the device, contact support — we will verify your identity before removing it.
      </Alert>
    );
  }

  return (
    <Card>
      <CardHeader
        title="Set up two-factor authentication"
        description="An authenticator app only. We do not offer SMS: SIM swap is the attack this prevents, and SMS does not prevent it."
      />

      <div className="space-y-5 p-5 pt-0">
        {error && <Alert tone="danger">{error}</Alert>}

        {stage.name !== "scan" ? (
          <>
            <div className="flex items-start gap-3">
              <Smartphone className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
              <p className="text-body-sm text-fg-muted">
                You will need an authenticator app — Google Authenticator, 1Password, Aegis, or any
                other that supports time-based codes.
              </p>
            </div>
            <Button onClick={begin} loading={stage.name === "enrolling"} loadingText="Preparing…">
              Begin setup
            </Button>
          </>
        ) : (
          <form onSubmit={verify} className="space-y-5" noValidate>
            <div>
              <p className="mb-3 text-body-sm text-fg">
                1. Scan this with your authenticator app.
              </p>
              {/*
                Supabase returns the QR as an SVG data URI. Rendered with a
                plain <img> rather than next/image: it is already inline, so
                there is nothing for the optimiser to fetch or resize.
              */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={stage.qr}
                alt="QR code for two-factor authentication setup"
                className="size-44 rounded-lg border border-border bg-white p-2"
              />
            </div>

            <div>
              <p className="mb-2 text-body-sm text-fg">
                Can&apos;t scan? Enter this key by hand instead.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="select-all break-all rounded-lg bg-bg-muted px-3 py-2 font-mono text-caption text-fg">
                  {stage.secret}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  leadingIcon={copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                  onClick={async () => {
                    await navigator.clipboard.writeText(stage.secret);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
            </div>

            <Field
              label="2. Enter the 6-digit code from your app"
              htmlFor="mfa-code"
              required
              hint="Codes change every 30 seconds. Use the current one."
            >
              <Input
                id="mfa-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                placeholder="000000"
                className="font-mono tracking-[0.3em]"
              />
            </Field>

            <div className="flex flex-wrap gap-3">
              <Button type="submit" loading={verifying} loadingText="Verifying…" disabled={code.length !== 6}>
                Turn on two-factor
              </Button>
              <Button type="button" variant="ghost" onClick={() => setStage({ name: "idle" })}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}

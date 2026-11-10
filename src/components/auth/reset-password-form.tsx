"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Eye, EyeOff, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import { createClient } from "@/lib/supabase/client";

/**
 * Choosing a new password.
 *
 * Reached only from a recovery link: /auth/confirm verifies the token hash
 * server-side, which signs the person in, and then sends them here. So this
 * screen does not need the old password — possession of the emailed link is
 * the proof, which is the whole point of a reset.
 *
 * It DOES check that a session exists. Landing here without one means the
 * link expired or was already used, and showing a password form that cannot
 * possibly save is worse than saying so.
 */

const PasswordSchema = z
  .object({
    password: z
      .string()
      .min(10, "Use at least 10 characters")
      .max(200)
      // Length does more for a password than character classes do, so the
      // only other rule is that it cannot be one of the obvious ones.
      .refine((p) => !/^(password|12345|qwerty|letmein)/i.test(p), "Pick something harder to guess"),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, {
    message: "Both passwords need to match",
    path: ["confirm"],
  });

export function ResetPasswordForm() {
  const router = useRouter();
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [show, setShow] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [sessionState, setSessionState] = React.useState<"checking" | "ready" | "expired">("checking");

  React.useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      setSessionState(data.user ? "ready" : "expired");
    });
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();

    const parsed = PasswordSchema.safeParse({ password, confirm });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
      setErrors(next);
      return;
    }

    setErrors({});
    setSaving(true);

    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password: parsed.data.password });

    setSaving(false);

    if (error) {
      // "New password should be different from the old password" is the
      // common one and is worth passing through verbatim — it tells them
      // exactly what to change.
      toast.error("Could not update your password", { description: error.message });
      return;
    }

    toast.success("Password updated", { description: "You are signed in with your new password." });
    router.push("/trips");
    router.refresh();
  }

  if (sessionState === "checking") {
    return <p className="text-body-sm text-fg-muted">Checking your link…</p>;
  }

  if (sessionState === "expired") {
    return (
      <Alert tone="warning" title="That link has expired">
        Reset links work once and last an hour. Ask for a new one and it will arrive in a moment.
        <div className="mt-3">
          <Button variant="secondary" size="sm" onClick={() => router.push("/forgot-password")}>
            Send a new link
          </Button>
        </div>
      </Alert>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Field
        label="New password"
        htmlFor="new-password"
        required
        hint="At least 10 characters. Longer beats complicated."
        error={errors.password}
      >
        <div className="relative">
          <Input
            id="new-password"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            autoFocus
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setErrors((p) => ({ ...p, password: "" }));
            }}
            aria-invalid={Boolean(errors.password)}
            className="pr-11"
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide password" : "Show password"}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-fg-muted hover:text-fg"
          >
            {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          </button>
        </div>
      </Field>

      <Field label="Confirm new password" htmlFor="confirm-password" required error={errors.confirm}>
        <Input
          id="confirm-password"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => {
            setConfirm(e.target.value);
            setErrors((p) => ({ ...p, confirm: "" }));
          }}
          aria-invalid={Boolean(errors.confirm)}
        />
      </Field>

      <Button
        type="submit"
        block
        size="lg"
        loading={saving}
        loadingText="Saving…"
        leadingIcon={saving ? undefined : <KeyRound aria-hidden />}
      >
        Set new password
      </Button>

      <p className="flex items-start gap-2 text-body-sm text-fg-subtle">
        <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        Setting a new password signs you in. Any other devices stay signed in until their session
        expires.
      </p>
    </form>
  );
}

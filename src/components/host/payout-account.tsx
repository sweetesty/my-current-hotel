"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { savePayoutAccountAction } from "@/server/actions/payout-account";

/**
 * Payout account form.
 *
 * The account number is write-only. It is sent to the payment provider, which
 * returns a recipient token; we keep the token, the bank and the last four
 * digits. Nothing here is ever rendered back into the page, so there is no
 * state in which the full number can leak from the UI.
 */

/** Paystack bank codes for Nigeria. Fetched from the provider in production. */
const BANKS = [
  { code: "044", name: "Access Bank" },
  { code: "023", name: "Citibank Nigeria" },
  { code: "050", name: "Ecobank Nigeria" },
  { code: "070", name: "Fidelity Bank" },
  { code: "011", name: "First Bank of Nigeria" },
  { code: "214", name: "First City Monument Bank" },
  { code: "058", name: "Guaranty Trust Bank" },
  { code: "030", name: "Heritage Bank" },
  { code: "082", name: "Keystone Bank" },
  { code: "076", name: "Polaris Bank" },
  { code: "101", name: "Providus Bank" },
  { code: "221", name: "Stanbic IBTC Bank" },
  { code: "068", name: "Standard Chartered Bank" },
  { code: "232", name: "Sterling Bank" },
  { code: "100", name: "Suntrust Bank" },
  { code: "032", name: "Union Bank of Nigeria" },
  { code: "033", name: "United Bank For Africa" },
  { code: "215", name: "Unity Bank" },
  { code: "035", name: "Wema Bank" },
  { code: "057", name: "Zenith Bank" },
] as const;

const Schema = z.object({
  bankCode: z.string().min(1, "Choose your bank"),
  accountNumber: z
    .string()
    .trim()
    .regex(/^\d{10}$/, "A Nigerian account number is exactly 10 digits"),
  accountName: z.string().trim().min(2, "Enter the name exactly as the bank holds it"),
});

export function PayoutAccountForm({ hasExisting }: { hasExisting: boolean }) {
  const router = useRouter();
  const [form, setForm] = React.useState({ bankCode: "", accountNumber: "", accountName: "" });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Schema.safeParse(form);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setSaving(true);

    // The server resolves the account with the provider, which returns the
    // real account holder's name. That name — not the one typed here — is
    // what gets matched against the verified identity. Trusting the typed
    // value would make the name check decorative.
    const result = await savePayoutAccountAction(parsed.data);

    setSaving(false);

    if (!result.ok) {
      setErrors({ accountNumber: result.error });
      return;
    }

    // Cleared immediately: the number has no reason to stay in component state
    // after submission.
    setForm({ bankCode: "", accountNumber: "", accountName: "" });

    toast.success(hasExisting ? "Payout account updated" : "Payout account added", {
      description: `${result.bankName} ending ${result.last4}, held by ${result.resolvedName}.`,
    });
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Field label="Bank" htmlFor="bankCode" required error={errors.bankCode}>
        <Select
          id="bankCode"
          value={form.bankCode}
          onChange={(e) => setForm((f) => ({ ...f, bankCode: e.target.value }))}
        >
          <option value="">Choose your bank</option>
          {BANKS.map((b) => (
            <option key={b.code} value={b.code}>
              {b.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field
        label="Account number"
        htmlFor="accountNumber"
        required
        hint="10 digits. We never display this back to you once saved."
        error={errors.accountNumber}
      >
        <Input
          id="accountNumber"
          inputMode="numeric"
          maxLength={10}
          autoComplete="off"
          value={form.accountNumber}
          onChange={(e) =>
            setForm((f) => ({ ...f, accountNumber: e.target.value.replace(/\D/g, "") }))
          }
          placeholder="0123456789"
        />
      </Field>

      <Field
        label="Account name"
        htmlFor="accountName"
        required
        hint="Exactly as your bank holds it. Must match your verified identity."
        error={errors.accountName}
      >
        <Input
          id="accountName"
          autoComplete="off"
          value={form.accountName}
          onChange={(e) => setForm((f) => ({ ...f, accountName: e.target.value }))}
        />
      </Field>

      <Alert tone="info" icon={ShieldCheck}>
        We confirm the account name with your bank before the first payout. If it does not match
        your verified identity, payouts stay on hold — this is what stops someone redirecting
        another host&apos;s earnings.
      </Alert>

      <Button type="submit" loading={saving} loadingText="Verifying with your bank…">
        {hasExisting ? "Update account" : "Add account"}
      </Button>
    </form>
  );
}

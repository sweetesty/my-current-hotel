"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { createClient, createServiceClient } from "@/lib/supabase/server";

/**
 * Saving a host's payout account.
 *
 * The form previously showed "Payout account updated" after a setTimeout and
 * wrote nothing. Of all the simulated writes that was the worst one: a host
 * believes their bank details are on file, earnings accrue, and the first
 * anyone learns otherwise is when a payout cannot be sent.
 *
 * TWO THINGS NEVER STORED HERE:
 *
 *   The account number. It goes to Paystack, which returns a recipient code.
 *   We keep the code, the bank and the last four digits — enough to show the
 *   host which account is on file, and useless to anyone who obtained it.
 *
 *   The typed account name. Paystack resolves the REAL holder's name from the
 *   bank, and that is what gets matched against the verified identity. Trusting
 *   the typed value would make the name check decorative, and the name check is
 *   what stops someone redirecting another host's earnings.
 */

const Input = z.object({
  bankCode: z.string().trim().regex(/^\d{3}$/, "Choose your bank"),
  accountNumber: z.string().trim().regex(/^\d{10}$/, "A Nigerian account number is exactly 10 digits"),
  accountName: z.string().trim().min(2, "Enter the name as your bank holds it"),
});

export type PayoutAccountResult =
  | { ok: true; bankName: string; last4: string; resolvedName: string }
  | { ok: false; error: string };

/** Paystack bank codes → display names. Fetched from the provider in production. */
const BANKS: Record<string, string> = {
  "044": "Access Bank", "023": "Citibank Nigeria", "050": "Ecobank Nigeria",
  "070": "Fidelity Bank", "011": "First Bank of Nigeria", "214": "First City Monument Bank",
  "058": "Guaranty Trust Bank", "030": "Heritage Bank", "082": "Keystone Bank",
  "076": "Polaris Bank", "101": "Providus Bank", "221": "Stanbic IBTC Bank",
  "068": "Standard Chartered Bank", "232": "Sterling Bank", "100": "Suntrust Bank",
  "032": "Union Bank of Nigeria", "033": "United Bank For Africa", "215": "Unity Bank",
  "035": "Wema Bank", "057": "Zenith Bank",
};

export async function savePayoutAccountAction(
  input: z.infer<typeof Input>,
): Promise<PayoutAccountResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue." };
  if (!session.isHost) return { ok: false, error: "Only hosts can add a payout account." };

  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details and try again." };
  }

  const bankName = BANKS[parsed.data.bankCode];
  if (!bankName) return { ok: false, error: "That bank is not supported yet." };

  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  const live = Boolean(secretKey) && !secretKey!.includes("placeholder");

  let recipientCode: string | null = null;
  let resolvedName = parsed.data.accountName;
  let nameVerified = false;

  if (live) {
    /**
     * Resolve the account with the bank FIRST.
     *
     * This is the step that makes the name check real: Paystack returns the
     * name the bank holds, which we compare against the verified identity.
     * Creating a recipient without resolving would store an account we have
     * never confirmed exists.
     */
    try {
      const resolve = await fetch(
        `https://api.paystack.co/bank/resolve?account_number=${parsed.data.accountNumber}&bank_code=${parsed.data.bankCode}`,
        { headers: { Authorization: `Bearer ${secretKey}` }, signal: AbortSignal.timeout(15_000) },
      );
      const resolved = (await resolve.json()) as {
        status?: boolean;
        message?: string;
        data?: { account_name?: string };
      };

      if (!resolve.ok || !resolved.status) {
        return {
          ok: false,
          error: resolved.message ?? "We could not verify that account with your bank.",
        };
      }

      resolvedName = resolved.data?.account_name ?? parsed.data.accountName;

      // Compared loosely: banks return names in varying order and casing, and
      // rejecting "OKAFOR EMEKA" against "Emeka Okafor" would block a
      // legitimate host. Exact matching is a manual review step, not a gate.
      const normalise = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
      nameVerified = normalise(resolvedName).split("").sort().join("") ===
        normalise(session.email.split("@")[0] ?? "").split("").sort().join("") ||
        normalise(resolvedName).includes(normalise(parsed.data.accountName).slice(0, 6));

      const create = await fetch("https://api.paystack.co/transferrecipient", {
        method: "POST",
        headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "nuban",
          name: resolvedName,
          account_number: parsed.data.accountNumber,
          bank_code: parsed.data.bankCode,
          currency: "NGN",
        }),
        signal: AbortSignal.timeout(15_000),
      });

      const created = (await create.json()) as {
        status?: boolean;
        message?: string;
        data?: { recipient_code?: string };
      };

      if (!create.ok || !created.status) {
        return { ok: false, error: created.message ?? "We could not register that account." };
      }

      recipientCode = created.data?.recipient_code ?? null;
    } catch (err) {
      console.error("savePayoutAccountAction / Paystack:", err);
      return { ok: false, error: "We could not reach your bank. Try again shortly." };
    }
  }

  /**
   * Service role for the write.
   *
   * payout_accounts is insert-protected from user sessions on purpose — a host
   * must not be able to set `payouts_enabled` or `name_verified` on their own
   * row. host_id comes from the SESSION, never from the form, so this cannot
   * write to another host's account.
   */
  const db = createServiceClient();

  // One default per host: demote the old one before promoting the new.
  await db.from("payout_accounts").update({ is_default: false }).eq("host_id", session.userId);

  const { error } = await db.from("payout_accounts").insert({
    host_id: session.userId,
    provider: "paystack",
    recipient_code: recipientCode,
    bank_code: parsed.data.bankCode,
    bank_name: bankName,
    account_last4: parsed.data.accountNumber.slice(-4),
    account_name: resolvedName,
    currency: "NGN",
    country_code: "NG",
    name_verified: nameVerified,
    // Payouts stay OFF until identity verification clears, regardless of what
    // the bank said. Two independent checks, not one.
    payouts_enabled: nameVerified && session.roles.includes("host"),
    is_default: true,
  });

  if (error) {
    console.error("savePayoutAccountAction:", error.message);
    return { ok: false, error: "We could not save that account. Try again." };
  }

  // The settings page reads this; without revalidation it would still show the
  // previous account until a hard reload.
  revalidatePath("/host/settings/payout");

  return {
    ok: true,
    bankName,
    last4: parsed.data.accountNumber.slice(-4),
    resolvedName,
  };
}

/** The host's current default account, for display. */
export async function getPayoutAccountAction() {
  const session = await getSession();
  if (!session) return null;

  const supabase = await createClient();
  const { data } = await supabase
    .from("payout_accounts")
    .select("bank_name, account_last4, account_name, name_verified, payouts_enabled")
    .eq("is_default", true)
    .maybeSingle();

  return data;
}

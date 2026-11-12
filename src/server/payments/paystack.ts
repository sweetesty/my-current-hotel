import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Paystack adapter.
 *
 * Deliberately behind a narrow interface so Flutterwave (or a second PSP for a
 * market Paystack does not serve) can be added without touching booking code.
 *
 * Two rules govern everything in this file:
 *
 *   1. The secret key never leaves the server. `server-only` makes importing
 *      this from a Client Component a build error rather than a key leak.
 *   2. The browser is never believed about payment status. A client saying
 *      "payment succeeded" is a claim, not a fact. Only a signature-verified
 *      webhook, or a server-initiated verify call, moves a booking to paid.
 */

const BASE = "https://api.paystack.co";

function secretKey() {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new Error("PAYSTACK_SECRET_KEY is not configured");
  return key;
}

/** Channels available to a Nigerian merchant account. */
export type PaystackChannel =
  | "card"
  | "bank"
  | "bank_transfer"
  | "ussd"
  | "qr"
  | "mobile_money"
  | "eft";

export type InitializeInput = {
  /** Our own reference. Must be unique and is what ties the charge to a booking. */
  reference: string;
  email: string;
  /** Minor units — kobo for NGN. Paystack expects the smallest unit. */
  amountMinor: number;
  currency: string;
  callbackUrl: string;
  channels?: PaystackChannel[];
  metadata?: Record<string, unknown>;
};

export type InitializeResult = {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
};

type PaystackEnvelope<T> = { status: boolean; message: string; data: T };

async function request<T>(
  path: string,
  init: RequestInit & { idempotencyKey?: string } = {},
): Promise<T> {
  const { idempotencyKey, ...rest } = init;

  const res = await fetch(`${BASE}${path}`, {
    ...rest,
    headers: {
      Authorization: `Bearer ${secretKey()}`,
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      ...rest.headers,
    },
    // Never let a payment call hang a request thread indefinitely.
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });

  const body = (await res.json().catch(() => null)) as PaystackEnvelope<T> | null;

  if (!res.ok || !body?.status) {
    throw new PaystackError(
      body?.message ?? `Paystack request failed (${res.status})`,
      res.status,
      path,
    );
  }

  return body.data;
}

export class PaystackError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly path: string,
  ) {
    super(message);
    this.name = "PaystackError";
  }
}

/* ------------------------------------------------------------- charging */

/**
 * Creates the transaction and returns a hosted checkout URL.
 *
 * The amount comes from a server-computed quote, never from the client. This is
 * the single most important line of defence in the payment flow: if the browser
 * could name its own price, nothing downstream could save us.
 */
export async function initializeTransaction(
  input: InitializeInput,
): Promise<InitializeResult> {
  const data = await request<{
    authorization_url: string;
    access_code: string;
    reference: string;
  }>("/transaction/initialize", {
    method: "POST",
    idempotencyKey: input.reference,
    body: JSON.stringify({
      reference: input.reference,
      email: input.email,
      amount: input.amountMinor,
      currency: input.currency,
      callback_url: input.callbackUrl,
      channels: input.channels ?? ["card", "bank_transfer", "ussd", "mobile_money"],
      metadata: input.metadata ?? {},
    }),
  });

  return {
    authorizationUrl: data.authorization_url,
    accessCode: data.access_code,
    reference: data.reference,
  };
}

export type VerifiedTransaction = {
  reference: string;
  status: "success" | "failed" | "abandoned" | "pending";
  amountMinor: number;
  currency: string;
  paidAt: string | null;
  channel: string | null;
  feesMinor: number | null;
  authorizationCode: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  cardBank: string | null;
  cardCountry: string | null;
  gatewayResponse: string | null;
  customerEmail: string | null;
};

/**
 * Server-side verification. Called from the webhook handler AND from the
 * callback page, because webhooks can be delayed and a guest staring at a
 * spinner deserves an answer sooner than that.
 */
export async function verifyTransaction(reference: string): Promise<VerifiedTransaction> {
  const d = await request<{
    reference: string;
    status: string;
    amount: number;
    currency: string;
    paid_at: string | null;
    channel: string | null;
    fees: number | null;
    gateway_response: string | null;
    customer?: { email?: string };
    authorization?: {
      authorization_code?: string;
      brand?: string;
      last4?: string;
      bank?: string;
      country_code?: string;
    };
  }>(`/transaction/verify/${encodeURIComponent(reference)}`);

  return {
    reference: d.reference,
    status: d.status as VerifiedTransaction["status"],
    amountMinor: d.amount,
    currency: d.currency,
    paidAt: d.paid_at,
    channel: d.channel,
    feesMinor: d.fees,
    authorizationCode: d.authorization?.authorization_code ?? null,
    cardBrand: d.authorization?.brand ?? null,
    cardLast4: d.authorization?.last4 ?? null,
    cardBank: d.authorization?.bank ?? null,
    cardCountry: d.authorization?.country_code ?? null,
    gatewayResponse: d.gateway_response,
    customerEmail: d.customer?.email ?? null,
  };
}

/* -------------------------------------------------------------- refunds */

export async function createRefund(input: {
  reference: string;
  amountMinor?: number;     // omit for a full refund
  reason?: string;
  idempotencyKey: string;
}) {
  return request<{ id: number; status: string; amount: number }>("/refund", {
    method: "POST",
    idempotencyKey: input.idempotencyKey,
    body: JSON.stringify({
      transaction: input.reference,
      ...(input.amountMinor ? { amount: input.amountMinor } : {}),
      merchant_note: input.reason,
    }),
  });
}

/* -------------------------------------------------------------- payouts */

/**
 * Resolves an account number to the name the bank holds for it.
 *
 * Used BEFORE a host's first payout to confirm the account belongs to the
 * verified identity. Paying into a third party's account is the most common
 * host-side fraud pattern and the easiest to prevent.
 */
export async function resolveAccountNumber(accountNumber: string, bankCode: string) {
  return request<{ account_number: string; account_name: string }>(
    `/bank/resolve?account_number=${accountNumber}&bank_code=${bankCode}`,
  );
}

export async function createTransferRecipient(input: {
  name: string;
  accountNumber: string;
  bankCode: string;
  currency: string;
}) {
  return request<{ recipient_code: string }>("/transferrecipient", {
    method: "POST",
    body: JSON.stringify({
      type: "nuban",
      name: input.name,
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      currency: input.currency,
    }),
  });
}

export async function initiateTransfer(input: {
  recipientCode: string;
  amountMinor: number;
  reason: string;
  reference: string;
}) {
  return request<{ transfer_code: string; status: string }>("/transfer", {
    method: "POST",
    idempotencyKey: input.reference,
    body: JSON.stringify({
      source: "balance",
      recipient: input.recipientCode,
      amount: input.amountMinor,
      reason: input.reason,
      reference: input.reference,
    }),
  });
}

export async function listBanks(country = "nigeria") {
  return request<{ name: string; code: string; active: boolean }[]>(
    `/bank?country=${country}&perPage=100`,
  );
}

/* ------------------------------------------------------------ webhooks */

/**
 * Verifies the `x-paystack-signature` header: HMAC-SHA512 of the RAW body with
 * the secret key.
 *
 * Two details that are easy to get wrong and fatal if you do:
 *
 *   · Hash the raw body string. Parsing to JSON and re-stringifying changes
 *     whitespace and key order, and the signature will never match.
 *   · Compare in constant time. A plain `===` leaks, through timing, how much
 *     of a forged signature was correct, which is enough to forge one byte at
 *     a time.
 */
export function verifyWebhookSignature(rawBody: string, signature: string | null): boolean {
  if (!signature) return false;

  const secret = process.env.PAYSTACK_WEBHOOK_SECRET ?? process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return false;

  const expected = createHmac("sha512", secret).update(rawBody, "utf8").digest("hex");

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  if (a.length !== b.length) return false;

  return timingSafeEqual(a, b);
}

export type PaystackWebhookEvent = {
  event: string;
  data: Record<string, unknown> & { reference?: string; status?: string; amount?: number };
};

/** Events we act on. Anything else is recorded and ignored. */
export const HANDLED_EVENTS = [
  "charge.success",
  "charge.failed",
  "transfer.success",
  "transfer.failed",
  "transfer.reversed",
  "refund.processed",
  "refund.failed",
] as const;

/* ------------------------------------------------------------ helpers */

/** `MCH-PAY-<bookingRef>-<attempt>` — traceable in the Paystack dashboard. */
export function paymentReference(bookingRef: string, attempt = 1) {
  return `MCH-PAY-${bookingRef.replace(/-/g, "")}-${attempt}`;
}

export function payoutReference(payoutId: string) {
  return `MCH-PO-${payoutId.replace(/-/g, "").slice(0, 20)}`;
}

/**
 * What THIS merchant account can actually charge in.
 *
 * This was a hardcoded ["NGN","GHS","ZAR","KES","USD"] — the currencies
 * Paystack supports as a company, not the ones enabled on our integration.
 * They are not the same thing, and the gap is a real failure: a guest booking
 * a Lisbon listing priced in dollars passed this check, reached Paystack, and
 * got back
 *
 *     {"status":false,"message":"Currency not supported by merchant"}
 *
 * which the checkout reported as "our payment provider didn't respond". It
 * responded immediately and said exactly what was wrong; we mistranslated a
 * validation error into an outage, and a guest who would have happily paid in
 * naira was simply stuck. Probed against the live key: NGN succeeds, GHS, ZAR,
 * KES and USD are all refused.
 *
 * Configurable, because enabling a currency is a Paystack dashboard setting
 * and should not need a code change to follow — but it defaults to NGN alone,
 * because offering a currency we cannot collect is worse than offering one.
 */
export const SUPPORTED_CURRENCIES = (
  process.env.PAYSTACK_CURRENCIES ?? "NGN"
)
  .split(",")
  .map((c) => c.trim().toUpperCase())
  .filter(Boolean);

export function isSupportedCurrency(currency: string): boolean {
  return SUPPORTED_CURRENCIES.includes(currency.toUpperCase());
}

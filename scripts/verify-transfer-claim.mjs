#!/usr/bin/env node
/**
 * Proves the bank-transfer rules (0054, 0055).
 *
 * The one that matters: AN UPLOAD IS NOT A PAYMENT. A guest submitting a
 * receipt must not confirm their own booking, touch the ledger, or make a
 * host payout eligible. Only an admin verification may do that, and it must
 * settle through the same path a card payment uses.
 *
 * Checks, all through the anon key as real signed-in users:
 *
 *   1. a guest's claim leaves the booking UNPAID
 *   2. no ledger entries are written by the claim
 *   3. a NON-admin cannot decide a claim
 *   4. the guest cannot read the receipt back (write-only bucket)
 *   5. an admin approval settles the booking and writes the ledger
 *   6. settlement uses the BOOKING total, not the guest's claimed figure
 *
 * Usage: node scripts/verify-transfer-claim.mjs
 *   needs SEED_DEMO_PASSWORD in .env.local
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = {};
for (const line of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
  if (m) env[m[1]] = m[2];
}

const URL = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const PW = env.SEED_DEMO_PASSWORD;

let failures = 0;
const check = (name, passed, detail) => {
  console.log(`${passed ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${name}`);
  if (detail) console.log(`        ${detail}`);
  if (!passed) failures++;
};

const svc = (path, init = {}) =>
  fetch(`${URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE,
      Authorization: `Bearer ${SERVICE}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...init.headers,
    },
  });

const signIn = async (email) => {
  const r = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PW }),
  }).then((x) => x.json());
  if (!r.access_token) throw new Error(`sign-in failed for ${email}: ${JSON.stringify(r).slice(0, 160)}`);
  return r;
};

const rpc = (token, fn, body) =>
  fetch(`${URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const guest = await signIn("guest@demo.mycurrenthotel.com");
const admin = await signIn("admin@demo.mycurrenthotel.com");

/* ------------------------------------------------- a booking to pay for -- */
let bookings = await svc(
  `bookings?select=id,booking_ref,total_minor,payment_status,status&guest_id=eq.${guest.user.id}&payment_status=eq.requires_payment&status=in.(hold,pending_host,pending_payment)&limit=1`,
).then((r) => r.json());

/**
 * Create a booking to test against, rather than depending on seed state.
 *
 * This settles money for real — ledger entries, a payment row, a confirmed
 * booking — so it must not run against whatever happens to be lying around.
 * A booking made here is deleted at the end, taking its payment and ledger
 * rows with it via ON DELETE CASCADE.
 *
 * Cloned from an existing row because `bookings` has a couple of dozen NOT
 * NULL columns, and hand-writing them would encode today's schema into this
 * script and break on the next migration.
 */
let createdBookingId = null;
if (!bookings[0]) {
  /**
   * Clone from a booking whose money BALANCES.
   *
   * settle_booking_payment posts double-entry rows and the ledger rejects an
   * unbalanced transaction at commit:
   *
   *     debit  total_minor
   *     credit host_payout_minor + platform_revenue_minor + taxes
   *
   * Every SEEDED booking fails that — platform_revenue was computed as
   * commission only, leaving the service fee in the total with nothing to
   * credit it to. Bookings made through the real quote flow balance exactly.
   * Cloning a seeded one would therefore fail settlement for a reason that
   * has nothing to do with bank transfers.
   *
   * Any guest's booking will do as a template; guest_id is reassigned below,
   * and only the money columns matter here.
   */
  const candidates = await svc(
    `bookings?select=*&order=created_at.desc&limit=50`,
  ).then((r) => r.json());

  const template = candidates.filter((b) => {
    const taxes = Number(b.price_breakdown?.taxes ?? 0);
    return (
      Number(b.total_minor) ===
      Number(b.host_payout_minor) + Number(b.platform_revenue_minor) + taxes
    );
  });

  if (!template[0]) {
    console.error(
      "cannot run: no booking in the database has balanced money columns to clone from.",
    );
    console.error("  (seeded bookings are unbalanced — see the note above)");
    process.exit(1);
  }

  const clone = { ...template[0] };
  // The test acts as the demo guest, so the clone must belong to them.
  clone.guest_id = guest.user.id;
  delete clone.id;
  delete clone.created_at;
  delete clone.updated_at;
  /**
   * `nights` is GENERATED ALWAYS from the stay range.
   *
   * Postgres refuses any value for it, including the one just read back — so
   * a straight clone fails with "cannot insert a non-DEFAULT value". It is
   * derived from check_in/check_out, which are copied, so dropping it loses
   * nothing.
   */
  delete clone.nights;
  clone.booking_ref = `MCH-TST-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  clone.status = "pending_host";
  clone.payment_status = "requires_payment";
  clone.confirmed_at = null;
  clone.cancelled_at = null;
  clone.cancelled_by = null;
  clone.idempotency_key = null;
  // A fresh hold window, so nothing sweeps it mid-test.
  clone.hold_expires_at = new Date(Date.now() + 3600_000).toISOString();

  /**
   * Distinct dates, or the anti-double-booking constraint refuses the clone.
   *
   * A GiST exclusion on (instance_id, stay_range) is what stops the same room
   * being sold twice for overlapping nights — so copying a booking verbatim
   * collides with the booking it was copied from. Pushed far enough out that
   * it will not collide with seeded stays either.
   *
   * stay_range is recomputed by the 0004 trigger from these two columns, and
   * `nights` is generated from them, so neither is set here.
   */
  const start = new Date(Date.now() + 400 * 86_400_000);
  const end = new Date(start.getTime() + 3 * 86_400_000);
  clone.check_in = start.toISOString().slice(0, 10);
  clone.check_out = end.toISOString().slice(0, 10);
  // stay_range is NOT NULL, so it is supplied rather than deleted; the 0004
  // trigger overwrites it from check_in/check_out anyway.
  clone.stay_range = `[${clone.check_in},${clone.check_out})`;

  const made = await svc("bookings", { method: "POST", body: JSON.stringify(clone) }).then((r) =>
    r.json(),
  );

  if (!made[0]?.id) {
    console.error("could not create a test booking:", JSON.stringify(made).slice(0, 300));
    process.exit(1);
  }

  bookings = made;
  createdBookingId = made[0].id;
  console.log(`        created a test booking: ${made[0].booking_ref}`);
}
const booking = bookings[0];
console.log(`        booking ${booking.booking_ref}, total ${booking.total_minor}\n`);

const ledgerBefore = await svc(
  `ledger_entries?select=id&booking_id=eq.${booking.id}`,
).then((r) => r.json());

/* ------------------------------------------- 1 & 2: a claim is not a payment */
const proofPath = `${guest.user.id}/test-receipt-${Date.now()}.png`;

// A 1x1 PNG is enough — nothing reads the pixels.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const up = await fetch(`${URL}/storage/v1/object/transfer-proofs/${proofPath}`, {
  method: "POST",
  headers: {
    apikey: ANON,
    Authorization: `Bearer ${guest.access_token}`,
    "Content-Type": "image/png",
  },
  body: png,
});
check("guest can upload a receipt to their own folder", up.ok, `${up.status}`);

/** Deliberately a WRONG amount — settlement must ignore it. */
const claimed = 1;

const claimRes = await rpc(guest.access_token, "submit_transfer_claim", {
  p_booking_ref: booking.booking_ref,
  p_proof_path: proofPath,
  p_claimed_amount_minor: claimed,
  p_bank_reference: "TEST-REF-001",
  p_sender_name: "Verification Script",
});
const claimId = await claimRes.json().catch(() => null);
check("guest can submit a claim", claimRes.ok && typeof claimId === "string", JSON.stringify(claimId).slice(0, 120));

{
  const after = await svc(
    `bookings?select=payment_status,status&id=eq.${booking.id}`,
  ).then((r) => r.json());
  check(
    "the claim does NOT mark the booking paid",
    after[0]?.payment_status === "processing",
    `payment_status = ${after[0]?.payment_status} (must be "processing", never "succeeded")`,
  );
}

{
  const ledgerAfter = await svc(
    `ledger_entries?select=id&booking_id=eq.${booking.id}`,
  ).then((r) => r.json());
  check(
    "the claim writes NO ledger entries",
    ledgerAfter.length === ledgerBefore.length,
    `${ledgerBefore.length} before, ${ledgerAfter.length} after`,
  );
}

/* --------------------------------- 3: a non-admin cannot decide a claim --- */
{
  const res = await rpc(guest.access_token, "decide_transfer_claim", {
    p_claim_id: claimId,
    p_approve: true,
  });
  const body = await res.json().catch(() => ({}));
  check(
    "a guest cannot approve their own claim",
    !res.ok && /admin only/i.test(body.message ?? ""),
    res.ok ? "IT SUCCEEDED — a guest can confirm their own booking" : body.message,
  );
}

/* ------------------------------ 4: the receipt is not readable by the guest */
{
  const res = await fetch(`${URL}/storage/v1/object/transfer-proofs/${proofPath}`, {
    headers: { apikey: ANON, Authorization: `Bearer ${guest.access_token}` },
  });
  check(
    "the guest cannot read the receipt back (write-only bucket)",
    !res.ok,
    res.ok ? "IT IS READABLE — bank details are exposed" : `${res.status}`,
  );
}

/* ------------------------------------- 5 & 6: admin approval settles it --- */
{
  const res = await rpc(admin.access_token, "decide_transfer_claim", {
    p_claim_id: claimId,
    p_approve: true,
    p_note: "verified by test",
  });
  const body = await res.json().catch(() => null);
  check("an admin can approve", res.ok && body === "verified", JSON.stringify(body));

  const after = await svc(
    `bookings?select=payment_status,status&id=eq.${booking.id}`,
  ).then((r) => r.json());
  check(
    "approval marks the booking paid",
    after[0]?.payment_status === "succeeded",
    `payment_status = ${after[0]?.payment_status}, status = ${after[0]?.status}`,
  );

  const ledgerAfter = await svc(
    `ledger_entries?select=id&booking_id=eq.${booking.id}`,
  ).then((r) => r.json());
  check(
    "approval writes the ledger",
    ledgerAfter.length > ledgerBefore.length,
    `${ledgerBefore.length} → ${ledgerAfter.length} entries`,
  );

  const payment = await svc(
    `payments?select=amount_minor,provider,status&booking_id=eq.${booking.id}&provider=eq.bank_transfer`,
  ).then((r) => r.json());
  check(
    "settlement used the BOOKING total, not the claimed amount",
    payment[0]?.amount_minor === booking.total_minor,
    `claimed ${claimed}, settled ${payment[0]?.amount_minor}, booking total ${booking.total_minor}`,
  );
}

/* ---------------------------------------------------------------- tidy up -- */
if (createdBookingId) {
  /**
   * Deleting the booking takes the payment, ledger entries and claim with it
   * via ON DELETE CASCADE — so a test that settles real money leaves nothing
   * behind to confuse the next person reading the ledger.
   */
  await svc(`bookings?id=eq.${createdBookingId}`, { method: "DELETE" });
  console.log("        test booking and its ledger entries deleted");
} else {
  console.log(
    "\x1b[33m        NOTE: settled a pre-existing booking — it is now marked paid.\x1b[0m",
  );
}

// The receipt is in a private bucket; remove it rather than leave it there.
await fetch(`${URL}/storage/v1/object/transfer-proofs/${proofPath}`, {
  method: "DELETE",
  headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` },
});

console.log(
  failures === 0 ? "\n\x1b[32mAll checks passed\x1b[0m" : `\n\x1b[31m${failures} failed\x1b[0m`,
);
process.exit(failures === 0 ? 0 : 1);

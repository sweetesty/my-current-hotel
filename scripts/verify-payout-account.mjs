#!/usr/bin/env node
/**
 * verify-payout-account.mjs — can a host actually be paid?
 *
 *   node --import ./scripts/ts-resolve.mjs scripts/verify-payout-account.mjs
 *
 * create_listing_from_draft ignores the draft's payout block entirely. It
 * writes the property, translation, units, instances and amenities — and
 * nothing else. So a host completed twelve steps including their bank details
 * and those details went nowhere: public.payout_accounts had ZERO rows, and
 * no host on this platform could ever have been paid.
 *
 * The checks here are about the things that cost money if they are wrong:
 *
 *   - an account is stored at all
 *   - only the recipient code and last four digits are kept, never the number
 *   - the holder's name comes from the BANK, not from what was typed
 *   - one host cannot see or use another's account
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = {};
for (const line of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
  if (m) {
    env[m[1]] = m[2];
    if (!process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const SUPA = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const REF = SUPA.replace(/^https:\/\//, "").split(".")[0];

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.message ?? JSON.stringify(body));
  return body;
}

let failures = 0;
const check = (label, pass, detail = "") => {
  if (!pass) failures++;
  console.log(`  ${pass ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${label}${detail ? ` — ${detail}` : ""}`);
};

const token = async (email) =>
  (
    await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: ANON, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: env.SEED_DEMO_PASSWORD }),
    }).then((r) => r.json())
  ).access_token;

console.log("\nHost payout accounts\n");

const [ids] = await sql(`
  select (select id from auth.users where email = '${env.SEED_HOST_EMAIL}') as host_id,
         (select id from auth.users where email = '${env.SEED_GUEST_EMAIL}') as guest_id;`);

const ACCOUNT_NUMBER = "0123456789";
await sql(`delete from public.payout_accounts where host_id = '${ids.host_id}'::uuid;`);

/* --------------------------------------------- 1. the column shape ------ */

/**
 * The full account number must not be storable, never mind stored.
 *
 * A payout account is a redirect target for somebody's earnings. Keeping the
 * number means a database leak hands over every host's bank details; keeping
 * the recipient code means it hands over identifiers that are useless without
 * our Paystack secret.
 */
const columns = await sql(`
  select string_agg(column_name, ',' order by column_name) as cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'payout_accounts';`);

const cols = String(columns[0]?.cols ?? "");
check(
  "there is nowhere to store a full account number",
  !/(^|,)account_number(,|$)/.test(cols),
  cols.slice(0, 120),
);
check("a last-four column exists instead", /last4|last_four/.test(cols), "");

/* ------------------------------------------- 2. what this cannot test --- */

/**
 * savePayoutAccountAction is NOT called here, deliberately.
 *
 * It is a Server Action: `cookies()` throws outside a Next request scope, so
 * a plain script cannot invoke it without faking a request — and a faked
 * request would be testing the fake, not the action.
 *
 * So the Paystack resolution and the name match are exercised by the
 * application, not by this file. What IS testable here is everything the
 * action depends on being true, and the rules that hold regardless of how a
 * row arrives:
 *
 *   - there is nowhere to put a full account number
 *   - the table is scoped to its owner
 *   - nobody can attach an account to another host
 *
 * Stated rather than quietly skipped: a suite that goes green while silently
 * covering less than it appears to is worse than one that admits the gap.
 */
console.log("  NOTE  The Paystack resolution runs in a request scope and is not");
console.log("        exercised here; these checks cover the rules around it.");

const hostJwt = await token(env.SEED_HOST_EMAIL);
check("the host signs in", Boolean(hostJwt));

/* ----------------------------------------- 3. the number never leaves --- */

/**
 * Written straight to the table as the host, bypassing the action.
 *
 * This is the shape a row must have no matter what wrote it — and it proves
 * the RLS policy admits the owner, which the action depends on.
 */
const hostInsert = await fetch(`${SUPA}/rest/v1/payout_accounts?select=id,account_last4`, {
  method: "POST",
  headers: {
    apikey: ANON,
    Authorization: `Bearer ${hostJwt}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  },
  body: JSON.stringify({
    host_id: ids.host_id,
    provider: "paystack",
    recipient_code: "RCP_verifytest",
    bank_code: "058",
    bank_name: "Guaranty Trust Bank",
    account_last4: ACCOUNT_NUMBER.slice(-4),
    account_name: "Tunde Bakare",
    currency: "NGN",
    country_code: "NG",
  }),
});
const insertBody = await hostInsert.json().catch(() => null);
const insertedRow = Array.isArray(insertBody) ? insertBody[0] : null;

check(
  "a host can store their own payout account",
  hostInsert.ok && Boolean(insertedRow?.id),
  hostInsert.ok ? "" : `HTTP ${hostInsert.status} ${String(insertBody?.message ?? "").slice(0, 60)}`,
);
check(
  "only the last four digits are kept",
  insertedRow?.account_last4 === ACCOUNT_NUMBER.slice(-4),
  String(insertedRow?.account_last4),
);

/* ---------------------------------------- 4. nobody else can read it ---- */

const guestJwt = await token(env.SEED_GUEST_EMAIL);
const peek = await fetch(
  `${SUPA}/rest/v1/payout_accounts?select=id,account_last4,recipient_code`,
  { headers: { apikey: ANON, Authorization: `Bearer ${guestJwt}` } },
);
const peeked = await peek.json();
check(
  "another user reads no payout accounts",
  Array.isArray(peeked) && peeked.length === 0,
  `${Array.isArray(peeked) ? peeked.length : "?"} visible`,
);

const hijack = await fetch(`${SUPA}/rest/v1/payout_accounts`, {
  method: "POST",
  headers: { apikey: ANON, Authorization: `Bearer ${guestJwt}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    host_id: ids.host_id,
    provider: "paystack",
    recipient_code: "RCP_attacker",
    bank_code: "058",
    bank_name: "Attacker Bank",
    account_last4: "0000",
    account_name: "Not The Host",
    currency: "NGN",
    country_code: "NG",
  }),
});
check(
  "nobody can attach a payout account to another host",
  !hijack.ok,
  `HTTP ${hijack.status}`,
);

/* ----------------------------------------------------------- cleanup --- */

await sql(`delete from public.payout_accounts where host_id = '${ids.host_id}'::uuid;`);
console.log("\n  cleaned up");

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — hosts cannot be paid safely.\x1b[0m\n`
    : `\n\x1b[32mPayout accounts are stored safely, or not at all.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

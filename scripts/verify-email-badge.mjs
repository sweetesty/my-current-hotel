#!/usr/bin/env node
/**
 * Proves the Email verification badge tracks reality (0042).
 *
 * A badge that is always green is indistinguishable from one that works, so
 * asserting "it says Verified now" proves nothing. This drives both
 * directions on a throwaway account:
 *
 *   1. create WITHOUT confirming  -> profiles.email_verified_at must be null
 *   2. confirm the address        -> the trigger must populate it
 *
 * Step 1 is the one that matters. Without it, a hardcoded green badge would
 * pass step 2 happily.
 *
 * The account is deleted on the way out.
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
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const headers = {
  apikey: SERVICE,
  Authorization: `Bearer ${SERVICE}`,
  "Content-Type": "application/json",
};

let failures = 0;
const check = (name, passed, detail) => {
  console.log(`${passed ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${name}`);
  if (detail) console.log(`        ${detail}`);
  if (!passed) failures++;
};

// The signup trigger and the sync trigger are not synchronous with the API
// response, so each read is given a moment to settle.
const settle = () => new Promise((r) => setTimeout(r, 1000));

const verifiedAt = async (id) => {
  const res = await fetch(`${URL}/rest/v1/profiles?id=eq.${id}&select=email_verified_at`, {
    headers,
  });
  const rows = await res.json();
  return rows[0]?.email_verified_at ?? null;
};

const email = `verify-badge-${Date.now()}@example.com`;

const created = await fetch(`${URL}/auth/v1/admin/users`, {
  method: "POST",
  headers,
  body: JSON.stringify({ email, password: "Tmp-Verify-9f3a!", email_confirm: false }),
}).then((r) => r.json());

if (!created.id) {
  console.error("could not create the throwaway user:", JSON.stringify(created).slice(0, 300));
  process.exit(1);
}

try {
  await settle();
  const before = await verifiedAt(created.id);
  check(
    "unconfirmed signup leaves the badge amber",
    before === null,
    `profiles.email_verified_at = ${JSON.stringify(before)} → badge renders "${before ? "Verified (WRONG)" : "Pending"}"`,
  );

  await fetch(`${URL}/auth/v1/admin/users/${created.id}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ email_confirm: true }),
  });

  await settle();
  const after = await verifiedAt(created.id);
  check(
    "confirming the address turns it green",
    after !== null,
    `profiles.email_verified_at = ${JSON.stringify(after)} → badge renders "${after ? "Verified" : "Pending (WRONG)"}"`,
  );
} finally {
  // Always, even if an assertion threw — a stray half-verified account in
  // auth.users is exactly the kind of debris that makes the next test lie.
  await fetch(`${URL}/auth/v1/admin/users/${created.id}`, { method: "DELETE", headers });
  console.log("        throwaway account deleted");
}

console.log(failures === 0 ? "\n\x1b[32mAll checks passed\x1b[0m" : `\n\x1b[31m${failures} failed\x1b[0m`);
process.exit(failures === 0 ? 0 : 1);

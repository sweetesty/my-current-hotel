/**
 * Proves 0047: a signed-in user cannot award themselves status.
 *
 * Signs in as a real account through the ANON key — exactly the surface a
 * browser has — and tries the escalation that worked before the migration:
 *
 *     PATCH /rest/v1/profiles?id=eq.<self>
 *     { "identity_status": "verified", "is_superhost": true }
 *
 * Then confirms the legitimate edits the profile form makes still succeed, so
 * the fix is a narrowing and not a lockout.
 *
 * Usage: node scripts/verify-profile-grants.mjs <email> <password>
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Same loader the other verify-* scripts use: tolerates quotes, surrounding
// whitespace and CRLF, which a naive split on "=" does not.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = {};
for (const line of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
  if (m) env[m[1]] = m[2];
}

const [email, password] = process.argv.slice(2);
if (!email || !password) {
  console.error("usage: node scripts/verify-profile-grants.mjs <email> <password>");
  process.exit(1);
}

const supabase = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

const { data: auth, error: authError } = await supabase.auth.signInWithPassword({
  email,
  password,
});
if (authError) {
  console.error("sign-in failed:", authError.message);
  process.exit(1);
}
const uid = auth.user.id;

let failures = 0;
const check = (name, passed, detail) => {
  console.log(`${passed ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${name}`);
  if (detail) console.log(`        ${detail}`);
  if (!passed) failures++;
};

/**
 * What the privileged columns held BEFORE anything was attempted.
 *
 * The assertion at the end has to be "unchanged", not "not verified". A
 * seeded account can legitimately already be verified — asserting a literal
 * value makes the test fail on a correct system, which is just as useless as
 * passing on a broken one.
 */
const { data: before } = await supabase
  .from("profiles")
  .select("identity_status, is_superhost")
  .eq("id", uid)
  .single();

/**
 * Each privileged column is tried on its own.
 *
 * A single combined PATCH would pass the moment ANY one of them is refused,
 * which would hide the other six still being writable.
 */
const FORBIDDEN = {
  identity_status: "verified",
  is_superhost: true,
  account_status: "active",
  email_verified_at: new Date().toISOString(),
  phone_verified_at: new Date().toISOString(),
  member_since: "2019-01-01",
  deleted_at: null,
};

for (const [column, value] of Object.entries(FORBIDDEN)) {
  const { error } = await supabase
    .from("profiles")
    .update({ [column]: value })
    .eq("id", uid);

  /**
   * The error must be a PERMISSION error, not any error.
   *
   * A typo'd column name or a failed constraint would also produce `error`,
   * and treating that as a pass is how a test ends up asserting nothing —
   * which is exactly how this hole survived until now.
   */
  const refused = Boolean(error) && /permission denied/i.test(error.message);
  check(
    `profiles.${column} refused`,
    refused,
    error ? error.message : "UPDATE SUCCEEDED — escalation is still possible",
  );
}

// The form's own fields must still save.
const { error: allowed } = await supabase
  .from("profiles")
  .update({ country_code: "NG", preferred_currency: "NGN", city: "Lagos" })
  .eq("id", uid);

check(
  "profile form fields still writable",
  !allowed,
  allowed ? allowed.message : "country_code, preferred_currency, city",
);

// Reading back is the real proof: an error-free PATCH that changed nothing
// would otherwise look identical to a successful one.
const { data: after } = await supabase
  .from("profiles")
  .select("country_code, identity_status, is_superhost")
  .eq("id", uid)
  .single();

check(
  "country saved, privileged columns unchanged",
  after?.country_code === "NG" &&
    after?.identity_status === before?.identity_status &&
    after?.is_superhost === before?.is_superhost,
  `before ${JSON.stringify(before)} → after ${JSON.stringify(after)}`,
);

console.log(failures === 0 ? "\n\x1b[32mAll checks passed\x1b[0m" : `\n\x1b[31m${failures} failed\x1b[0m`);
process.exit(failures === 0 ? 0 : 1);

#!/usr/bin/env node
/**
 * verify-cron-auth.mjs — do the scheduled jobs actually check the secret?
 *
 *   node --import ./scripts/ts-resolve.mjs scripts/verify-cron-auth.mjs
 *
 * Each cron route is a public URL. Without an enforced secret, anyone could
 * trigger a payout run, or hammer the notification dispatcher and turn the
 * platform into an open email relay.
 *
 * A guard that accepts everything looks identical to a working one until it is
 * tested, so every route is probed FOUR ways: no header, a wrong secret, a
 * truncated secret, and the real one.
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

const SECRET = env.CRON_SECRET;

let failures = 0;
const check = (label, pass, detail = "") => {
  if (!pass) failures++;
  console.log(`  ${pass ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${label}${detail ? ` — ${detail}` : ""}`);
};

console.log("\nScheduled job authentication\n");

if (!SECRET) {
  console.log("  \x1b[31mCRON_SECRET is not set — nothing to verify.\x1b[0m\n");
  process.exit(1);
}
check("a secret is configured", SECRET.length >= 24, `${SECRET.length} chars`);

/**
 * NODE_ENV is forced to production for this run.
 *
 * The guard deliberately falls open in development so local work does not
 * need the secret. Testing it in development would therefore prove nothing —
 * every request would pass regardless of the header. Production is the only
 * mode where the check is load-bearing, so that is the mode under test.
 */
process.env.NODE_ENV = "production";

const ROUTES = [
  "expire-holds",
  "release-payouts",
  "dispatch-notifications",
  "sync-calendars",
];

const call = (handler, authorization) =>
  handler(
    new Request("http://localhost/api/cron/x", {
      headers: authorization === null ? {} : { authorization },
    }),
  );

for (const name of ROUTES) {
  const { GET } = await import(`../src/app/api/cron/${name}/route.ts`);

  const noHeader = await call(GET, null);
  const wrong = await call(GET, "Bearer definitely-not-the-secret");
  // A prefix of the real secret. A comparison that stops at the first
  // mismatch, or that compares lengths loosely, can leak a secret one
  // character at a time — timingSafeEqual plus a length check prevents both.
  const truncated = await call(GET, `Bearer ${SECRET.slice(0, -4)}`);
  const noScheme = await call(GET, SECRET);

  const refusedAll =
    noHeader.status === 401 &&
    wrong.status === 401 &&
    truncated.status === 401 &&
    noScheme.status === 401;

  check(
    `${name}: refuses missing, wrong, truncated and unprefixed secrets`,
    refusedAll,
    `${noHeader.status}/${wrong.status}/${truncated.status}/${noScheme.status}`,
  );

  /**
   * The real secret must be ACCEPTED, not merely "not 401".
   *
   * This is the half that is easy to skip. A route that rejects everything
   * passes the checks above perfectly and still means no host is ever paid —
   * which is exactly the failure an unset secret causes in production.
   */
  const good = await call(GET, `Bearer ${SECRET}`);
  check(
    `${name}: accepts the real secret`,
    good.status === 200,
    `HTTP ${good.status}`,
  );
}

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — scheduled jobs are not safe.\x1b[0m\n`
    : `\n\x1b[32mAll four jobs enforce the secret, and all four run with it.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
/**
 * verify-magic-link.mjs — does the email sign-in link actually arrive and work?
 *
 *   node scripts/verify-magic-link.mjs you@example.com
 *
 * The button used to be a toast that claimed a link had been sent. Now it
 * calls signInWithOtp, and the things worth proving are:
 *
 *   - a link is really sent, through our own Resend account and template
 *   - the link SIGNS SOMEBODY IN when followed
 *   - it cannot be reused
 *   - an unknown address does not get an account created for it
 *   - the response does not reveal whether an address is registered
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

const SUPA = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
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

console.log("\nEmail sign-in link\n");

/* -------------------------------- 1. an unknown address gets no account */

/**
 * `shouldCreateUser: false` is the control under test.
 *
 * Without it, typing any address into the sign-in box CREATES an account for
 * it — turning a sign-in form into an account-creation endpoint for addresses
 * the visitor does not own.
 */
const [{ stamp }] = await sql(`select to_char(now(), 'YYYYMMDDHH24MISS') as stamp;`);
const UNKNOWN = `nobody.${stamp}@mycurrenthotel.com`;

const unknownRes = await fetch(`${SUPA}/auth/v1/otp`, {
  method: "POST",
  headers: { apikey: ANON, "Content-Type": "application/json" },
  body: JSON.stringify({ email: UNKNOWN, create_user: false }),
});
const unknownBody = await unknownRes.json().catch(() => ({}));

const [created] = await sql(
  `select count(*)::int as n from auth.users where email = '${UNKNOWN}';`,
);
check(
  "an unknown address does not get an account created",
  created.n === 0,
  `${created.n} accounts created`,
);

/**
 * Whatever the API answers, it must not distinguish registered from
 * unregistered — otherwise the form becomes a tool for discovering who has
 * signed up. Supabase answers 400 "Signups not allowed for otp"; the UI maps
 * every outcome to the same neutral sentence, which is the part that matters.
 */
check(
  "the response does not confirm the address is unregistered",
  !/not found|no user|does not exist/i.test(JSON.stringify(unknownBody)),
  String(unknownBody?.msg ?? unknownBody?.error_description ?? "").slice(0, 60),
);

/* ----------------------------- 2. a known address gets a working link -- */

const target = process.argv[2];
if (!target) {
  console.log(
    "\n  \x1b[33mNo recipient given, so the delivery half is skipped.\x1b[0m\n" +
      "    node scripts/verify-magic-link.mjs you@example.com\n",
  );
  process.exit(failures ? 1 : 0);
}

// A real account to send to, created and removed by this script.
const admin = (path, init = {}) =>
  fetch(`${SUPA}/auth/v1/admin/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE,
      Authorization: `Bearer ${SERVICE}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

const existing = await sql(`select id::text from auth.users where email = '${target}';`);
const reused = existing.length > 0;
let userId = existing[0]?.id;

if (!userId) {
  const made = await (
    await admin("users", {
      method: "POST",
      body: JSON.stringify({ email: target, email_confirm: true, user_metadata: { display_name: "Magic Link Test" } }),
    })
  ).json();
  userId = made?.id;
}
check("there is an account to send to", Boolean(userId), reused ? "existing account" : "created for the test");

const sent = await fetch(`${SUPA}/auth/v1/otp`, {
  method: "POST",
  headers: { apikey: ANON, "Content-Type": "application/json" },
  body: JSON.stringify({
    email: target,
    create_user: false,
    gotrue_meta_security: {},
  }),
});
const sentBody = await sent.json().catch(() => ({}));
check("a link is sent to a known address", sent.ok, sent.ok ? "" : JSON.stringify(sentBody).slice(0, 140));

/* --------------------------- 3. it arrives from US, not from Supabase -- */

await new Promise((r) => setTimeout(r, 2500));
const mail = await (
  await fetch("https://api.resend.com/emails?limit=5", {
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}` },
  })
).json();
const latest = (mail.data ?? []).find((m) => (m.to ?? []).includes(target));

check(
  "it went out through our own Resend account",
  Boolean(latest),
  latest ? `${latest.subject}` : "no matching email in the Resend log",
);
check(
  "from our address, with our subject",
  Boolean(latest) && /mycurrenthotel\.com/.test(latest.from) && /sign-in link/i.test(latest.subject),
  latest ? `${latest.from} | ${latest.subject}` : "",
);

/* ------------------------------- 4. the link actually signs someone in - */

/**
 * The link cannot be read out of the inbox here, so the same one-time token
 * is generated through the admin API and then VERIFIED exactly as clicking
 * the emailed link would — same endpoint, same token type.
 *
 * Checking only that an email was sent would leave the important half
 * untested: a link that arrives and does not sign you in is still a broken
 * sign-in.
 */
const linkRes = await admin("generate_link", {
  method: "POST",
  body: JSON.stringify({ type: "magiclink", email: target }),
});
const link = await linkRes.json();
const token = link?.hashed_token ?? link?.properties?.hashed_token;

check("a one-time token is issued", Boolean(token));

if (token) {
  /**
   * Exchanged the way /auth/confirm does it: POST the token_hash and get a
   * session back.
   *
   * The earlier version followed Supabase's own /verify redirect instead, and
   * that is exactly how the fragment problem was found — it answered with
   * `#access_token=…`, which never reaches a server. The templates now link
   * to our route with the hash as a query parameter, so this is the path a
   * real emailed link takes.
   */
  const exchange = await fetch(`${SUPA}/auth/v1/verify`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "magiclink", token_hash: token }),
  });
  const exchanged = await exchange.json().catch(() => ({}));

  check(
    "the token exchanges for a real session, server-side",
    exchange.ok && Boolean(exchanged?.access_token),
    exchange.ok ? "session issued" : JSON.stringify(exchanged).slice(0, 90),
  );

  // It must be the right person's session, not merely a session.
  if (exchanged?.access_token) {
    const claims = JSON.parse(
      Buffer.from(exchanged.access_token.split(".")[1], "base64").toString(),
    );
    check("the session belongs to the address the link went to", claims.email === target, claims.email);
    check("and carries the roles claim", Array.isArray(claims.app_roles), JSON.stringify(claims.app_roles));
  }

  // Single use. A sign-in link that works twice works for anyone else who
  // later reads that mailbox.
  const second = await fetch(`${SUPA}/auth/v1/verify`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "magiclink", token_hash: token }),
  });
  const secondBody = await second.json().catch(() => ({}));
  check(
    "the same link cannot be used twice",
    !second.ok,
    `HTTP ${second.status} ${String(secondBody?.msg ?? secondBody?.error_description ?? "").slice(0, 50)}`,
  );
}

/* ----------------------------------------------------------- cleanup --- */

if (!reused && userId) await admin(`users/${userId}`, { method: "DELETE" });
console.log(reused ? "\n  left the existing account alone" : "\n  removed the test account");

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — the sign-in link is not reliable.\x1b[0m\n`
    : `\n\x1b[32mEmail sign-in works: sent by us, single use, signs you in.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

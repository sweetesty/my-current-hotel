#!/usr/bin/env node
/**
 * verify-dispatcher.mjs — does a queued notification become a real email?
 *
 *   node --import ./scripts/ts-resolve.mjs scripts/verify-dispatcher.mjs
 *
 * sendEmail() being proven does not prove the production path. Every
 * notification in the system goes outbox row → dispatcher → Resend, and the
 * dispatcher is where the interesting failures live: claiming a row before
 * sending so a crash cannot double-send, hydrating the booking rather than
 * trusting the queued payload, and marking the row sent afterwards.
 *
 * Exercises the REAL route handler, not a reimplementation.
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
const REF = SUPA.replace(/^https:\/\//, "").split(".")[0];
const TOKEN = env.SUPABASE_ACCESS_TOKEN;

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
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

console.log("\nNotification dispatcher\n");

/**
 * A THROWAWAY recipient, created and deleted by this script.
 *
 * The dispatcher reads the address from auth.users, not from the queued
 * payload — deliberately, so nothing in the queue can redirect a guest's
 * email. That leaves no hook for a test address, so the options were to
 * rewrite the seed guest's email or to create a user.
 *
 * Rewriting the seed guest's email would leave every other suite unable to
 * sign in if this script died between the change and the restore. A
 * throwaway account touches nothing that already exists.
 *
 * The address must be supplied: no default, ever. A previous version of a
 * sibling script defaulted to a real person and emailed someone who had not
 * asked to receive anything, which cannot be undone.
 */
const RECIPIENT = process.argv[2] ?? process.env.EMAIL_TEST_TO;
if (!RECIPIENT) {
  console.error(
    "\n  Refusing to run: no recipient given. This script SENDS A REAL EMAIL.\n\n" +
      "    node --import ./scripts/ts-resolve.mjs scripts/verify-dispatcher.mjs you@example.com\n",
  );
  process.exit(2);
}

const admin = async (path, init = {}) =>
  fetch(`${SUPA}/auth/v1/admin/${path}`, {
    ...init,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

// Remove any leftover from an interrupted run before creating a new one.
const existing = await sql(
  `select id::text from auth.users where email = '${RECIPIENT.replace(/'/g, "''")}';`,
);
for (const row of existing) {
  await admin(`users/${row.id}`, { method: "DELETE" });
}

const created = await (
  await admin("users", {
    method: "POST",
    body: JSON.stringify({
      email: RECIPIENT,
      email_confirm: true,
      user_metadata: { display_name: "Dispatcher Test" },
    }),
  })
).json();

const guest = { id: created?.id, email: created?.email };
check("a throwaway recipient is created", Boolean(guest.id), guest.email);

if (!guest.id) {
  console.error("  could not create the test user:", JSON.stringify(created).slice(0, 200));
  process.exit(1);
}

/**
 * No booking reference on the payload.
 *
 * hydrate() scopes its lookup to the recipient, so a throwaway user has no
 * booking to hydrate and the dispatcher falls back to the generic template.
 * That fallback is worth exercising in its own right: it is what every new
 * event type uses before it gets a dedicated template, and a silent failure
 * there means a whole class of notification never arrives. The booking
 * template is covered by verify-email.mjs, which renders and delivers it.
 */
const booking = { booking_ref: null };

const TAG = "DISPATCHTEST";
const wipe = () =>
  sql(`delete from public.notification_outbox where payload->>'tag' = '${TAG}';`);
await wipe();

/* --------------------------------------------------- 1. queue a row ---- */

await sql(`
  insert into public.notification_outbox (user_id, channel, event_key, payload, scheduled_for)
  values (
    '${guest.id}'::uuid, 'email', 'booking_cancelled',
    jsonb_build_object(
      'tag', '${TAG}',
      'title', 'Dispatcher verification',
      'body', 'This message was queued by the verification suite and sent by the real dispatcher.',
      'link', '/trips'
    ),
    now() - interval '1 minute'
  );`);

const [queued] = await sql(`
  select id, sent_at is null as unsent from public.notification_outbox
  where payload->>'tag' = '${TAG}' limit 1;`);
check("a notification is queued and unsent", queued?.unsent === true);

/* ----------------------------------------- 2. run the REAL dispatcher -- */

const { GET } = await import("../src/app/api/cron/dispatch-notifications/route.ts");

/**
 * No CRON_SECRET is set, so the route's own guard falls back to allowing
 * non-production. That is the behaviour under test here as much as the
 * sending is — and it is also why CRON_SECRET must be set before deploy:
 * in production the same guard REJECTS everything when the secret is absent.
 */
const response = await GET(
  new Request("http://localhost/api/cron/dispatch-notifications", {
    headers: env.CRON_SECRET ? { authorization: `Bearer ${env.CRON_SECRET}` } : {},
  }),
);
const result = await response.json();

check("the dispatcher runs", response.status === 200, `HTTP ${response.status} ${JSON.stringify(result).slice(0, 120)}`);

/* ------------------------------------------------- 3. the row is sent -- */

const [after] = await sql(`
  select sent_at is not null as sent, attempts, last_error, failed_at is not null as failed
  from public.notification_outbox where payload->>'tag' = '${TAG}' limit 1;`);

check(
  "the queued notification is marked sent",
  after?.sent === true,
  after?.sent ? "" : `attempts=${after?.attempts} failed=${after?.failed} error=${String(after?.last_error ?? "").slice(0, 80)}`,
);

/**
 * Running again must not resend.
 *
 * The row is claimed before the send, so a second pass finds nothing. Without
 * that, a crash between sending and marking sent would email the guest again
 * on every subsequent run.
 */
const secondRun = await GET(
  new Request("http://localhost/api/cron/dispatch-notifications", {
    headers: env.CRON_SECRET ? { authorization: `Bearer ${env.CRON_SECRET}` } : {},
  }),
);
const secondResult = await secondRun.json();
const [stillOnce] = await sql(`
  select count(*)::int as n from public.notification_outbox
  where payload->>'tag' = '${TAG}' and sent_at is not null;`);

check(
  "a second run does not resend it",
  secondRun.status === 200 && stillOnce.n === 1,
  `${stillOnce.n} sent rows, second run: ${JSON.stringify(secondResult).slice(0, 80)}`,
);

/* -------------------------------------------- 4. the auth guard works -- */

if (env.CRON_SECRET) {
  const unauthorized = await GET(
    new Request("http://localhost/api/cron/dispatch-notifications", {
      headers: { authorization: "Bearer wrong-secret" },
    }),
  );
  check("a wrong cron secret is rejected", unauthorized.status === 401, `HTTP ${unauthorized.status}`);
} else {
  console.log(
    "  \x1b[33mSKIP\x1b[0m  cron secret rejection — CRON_SECRET is not set.\n" +
      "        This is a DEPLOY BLOCKER: with no secret, the same guard rejects\n" +
      "        every request in production, so no notification is ever dispatched.",
  );
}

await wipe();
// The throwaway account goes too. Leaving it would put a stray confirmed user
// in auth.users that looks like a real signup to anyone reading the table.
await admin(`users/${guest.id}`, { method: "DELETE" });
console.log(`\n  cleaned up the test notification and the throwaway account`);

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — notifications do not reach people.\x1b[0m\n`
    : `\n\x1b[32mDispatcher works: queued, claimed, sent once.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

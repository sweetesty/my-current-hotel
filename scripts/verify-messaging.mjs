#!/usr/bin/env node
/**
 * verify-messaging.mjs — can two people actually talk, and does redaction hold?
 *
 *   node scripts/verify-messaging.mjs
 *
 * The composer appended to local state and showed "Message sent". Nothing was
 * stored, and no thread could be created at all — there is no INSERT policy on
 * threads.
 *
 * The important check here is not that a message lands. It is that the contact
 * redaction is REAL: apply_message_redaction writes filtered text to
 * body_redacted and leaves the original in body, so the whole control depended
 * on whether `body` was readable. It was. This asserts it no longer is.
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

const token = async (email) =>
  (
    await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: ANON, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: env.SEED_DEMO_PASSWORD }),
    }).then((r) => r.json())
  ).access_token;

const rest = (jwt, path, init = {}) =>
  fetch(`${SUPA}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${jwt}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers ?? {}),
    },
  });

const rpc = (jwt, fn, args) =>
  rest(jwt, `rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });

console.log("\nMessaging and contact redaction\n");

const guestJwt = await token(env.SEED_GUEST_EMAIL);
const hostJwt = await token(env.SEED_HOST_EMAIL);
check("guest and host sign in", Boolean(guestJwt && hostJwt));

/**
 * A property the SEED HOST actually owns.
 *
 * The first version took the first published property and assumed the seed
 * host was its host. They were not — so the host was never a participant,
 * read zero messages, and could not reply. Three "failures" that were all
 * one wrong assumption in the fixture query.
 */
const [seed] = await sql(`
  select p.id as property_id, p.host_id,
         (select id from auth.users where email = '${env.SEED_GUEST_EMAIL}') as guest_id
  from public.properties p
  where p.status = 'published'
    and p.host_id = (select id from auth.users where email = '${env.SEED_HOST_EMAIL}')
  limit 1;`);

if (!seed) {
  console.log("\n\x1b[31mThe seed host owns no published property — cannot test.\x1b[0m\n");
  process.exit(1);
}

// Threads created by this run, cleaned up at the end.
const wipe = async () =>
  sql(`
    delete from public.messages where thread_id in
      (select id from public.threads where subject like 'MSGTEST%');
    delete from public.thread_participants where thread_id in
      (select id from public.threads where subject like 'MSGTEST%');
    delete from public.threads where subject like 'MSGTEST%';
    delete from public.booking_events where booking_id in (select id from public.bookings where booking_ref = 'MSGTEST-BK');
    delete from public.bookings where booking_ref = 'MSGTEST-BK';`);
await wipe();

/* ------------------------------------------------- 1. starting a thread -- */

const PHONE = "Call me on 0803 123 4567 or tunde@example.com to arrange keys.";

const started = await rpc(guestJwt, "start_thread", {
  p_property_id: seed.property_id,
  p_subject: "MSGTEST enquiry",
  p_body: PHONE,
});
const threadId = await started.json();

check("guest can start a thread about a listing", started.ok && typeof threadId === "string",
  started.ok ? "" : JSON.stringify(threadId).slice(0, 120));

if (typeof threadId !== "string") {
  console.log("\n\x1b[31mCannot continue without a thread.\x1b[0m\n");
  process.exit(1);
}

const [participants] = await sql(
  `select count(*)::int as n from public.thread_participants where thread_id = '${threadId}'::uuid;`,
);
check("both parties are participants", participants.n === 2, `${participants.n} participants`);

/* ---------------------------------------- 2. the thread is reused, not duped */

const again = await rpc(guestJwt, "start_thread", {
  p_property_id: seed.property_id,
  p_subject: "MSGTEST enquiry",
  p_body: "A second enquiry about the same listing.",
});
const againId = await again.json();
check("a second enquiry reuses the same thread", againId === threadId);

/* -------------------------------------- 3. THE REDACTION IS ACTUALLY REAL - */

// Pre-booking: there is no confirmed booking on this thread, so contact
// details must be stripped.
const hostReads = await rest(
  hostJwt,
  `messages?thread_id=eq.${threadId}&select=id,body_redacted,flagged&order=created_at.asc&limit=1`,
);
const [firstMsg] = (await hostReads.json()) ?? [];

check(
  "the phone number is stripped from what the host reads",
  Boolean(firstMsg) && !/0803\s?123\s?4567/.test(firstMsg.body_redacted ?? ""),
  JSON.stringify(firstMsg?.body_redacted ?? "").slice(0, 90),
);
check(
  "the email address is stripped too",
  Boolean(firstMsg) && !/tunde@example\.com/i.test(firstMsg.body_redacted ?? ""),
);
check("the attempt is flagged for moderation", firstMsg?.flagged === true);

/**
 * The check this file exists for.
 *
 * Before 0028 the redaction was cosmetic: `authenticated` held a table-level
 * SELECT grant, so the recipient could ask for the original column and read
 * the number the platform believed it had removed.
 */
const rawAttempt = await rest(hostJwt, `messages?thread_id=eq.${threadId}&select=body&limit=1`);
const rawBody = await rawAttempt.json();

check(
  "the UNREDACTED body cannot be read back at all",
  !rawAttempt.ok,
  `HTTP ${rawAttempt.status} ${String(rawBody?.message ?? "").slice(0, 60)}`,
);

// And not by the sender either — the filtering must be visible to the one
// person who can rewrite the message.
const senderRaw = await rest(guestJwt, `messages?thread_id=eq.${threadId}&select=body&limit=1`);
check("not even the sender can read their own unredacted text", !senderRaw.ok, `HTTP ${senderRaw.status}`);

/* ---------------------------------------------- 4. outsiders see nothing -- */

const [stranger] = await sql(`
  select email from auth.users
  where email not in ('${env.SEED_GUEST_EMAIL}','${env.SEED_HOST_EMAIL}','${env.SEED_ADMIN_EMAIL}') order by id limit 1;`);
const strangerJwt = await token(stranger.email);

const peek = await rest(strangerJwt, `messages?thread_id=eq.${threadId}&select=id,body_redacted`);
const peeked = await peek.json();
check(
  "someone outside the thread reads nothing from it",
  Array.isArray(peeked) && peeked.length === 0,
  `${Array.isArray(peeked) ? peeked.length : "?"} messages visible`,
);

const intrude = await rest(strangerJwt, "messages", {
  method: "POST",
  body: JSON.stringify({ thread_id: threadId, sender_id: null, body: "Butting in." }),
});
check("someone outside the thread cannot post into it", !intrude.ok, `HTTP ${intrude.status}`);

/* -------------------------------------------- 5. the host can reply ------ */

const reply = await rest(hostJwt, "messages?select=id,body_redacted", {
  method: "POST",
  body: JSON.stringify({ thread_id: threadId, sender_id: seed.host_id, body: "Happy to help — the flat is free that week." }),
});
check("the host can reply", reply.ok, reply.ok ? "" : `HTTP ${reply.status}`);

const [lastAt] = await sql(
  `select last_message_at is not null as bumped from public.threads where id = '${threadId}'::uuid;`,
);
check("the thread's last-message time is bumped", lastAt?.bumped === true);

/* ------------------------------- 6. a confirmed booking lifts redaction -- */

/**
 * Once money has changed hands there is no reason to withhold a phone number;
 * withholding it then just makes the platform an obstacle.
 *
 * The booking is CREATED here rather than looked up. The first version looked
 * for an existing confirmed booking on this property, found none, and skipped
 * — leaving the branch that decides when contact details are allowed through
 * entirely untested while the run still reported success.
 */
await sql(`
  insert into public.bookings (
    booking_ref, property_id, unit_id, instance_id, guest_id, host_id,
    status, payment_status, stay_range, check_in, check_out, adults,
    listing_currency, charge_currency, price_breakdown,
    total_minor, host_payout_minor, platform_revenue_minor,
    cancellation_policy_snapshot
  )
  select 'MSGTEST-BK', p.id, u.id, ui.id, '${seed.guest_id}'::uuid, p.host_id,
         'confirmed'::public.booking_status, 'succeeded'::public.payment_status,
         daterange((current_date + 40), (current_date + 43), '[)'),
         (current_date + 40), (current_date + 43), 2,
         p.currency, p.currency, '{}'::jsonb, 400000, 352000, 48000,
         '{"tier":"moderate"}'::jsonb
  from public.properties p
  join public.units u on u.property_id = p.id
  join public.unit_instances ui on ui.unit_id = u.id
  where p.id = '${seed.property_id}'::uuid
  limit 1;

  update public.threads set booking_id =
    (select id from public.bookings where booking_ref = 'MSGTEST-BK')
  where id = '${threadId}'::uuid;`);

const [hasBooking] = await sql(
  `select booking_id is not null as linked from public.threads where id = '${threadId}'::uuid;`,
);

if (hasBooking?.linked) {
  const afterBooking = await rest(hostJwt, "messages?select=id,body_redacted,flagged", {
    method: "POST",
    body: JSON.stringify({
      thread_id: threadId,
      sender_id: seed.host_id,
      body: "You can reach me on 0803 123 4567 when you land.",
    }),
  });
  const keptRows = await afterBooking.json();
  const kept = Array.isArray(keptRows) ? keptRows[0] : undefined;
  const keptRes = await rest(
    hostJwt,
    `messages?id=eq.${kept?.id}&select=body_redacted,flagged`,
  );
  const [keptRow] = (await keptRes.json()) ?? [];

  check(
    "once the booking is confirmed, contact details pass through",
    /0803\s?123\s?4567/.test(keptRow?.body_redacted ?? ""),
    JSON.stringify(keptRow?.body_redacted ?? "").slice(0, 70),
  );
  check("and that message is not flagged", keptRow?.flagged === false);
} else {
  console.log("  \x1b[33mSKIP\x1b[0m  post-booking redaction lift — no confirmed booking on this property");
}

/* -------------------------------------------- 7. marking a thread read --- */

await rpc(guestJwt, "mark_thread_read", { p_thread_id: threadId });
const [readAt] = await sql(`
  select last_read_at is not null as marked from public.thread_participants
  where thread_id = '${threadId}'::uuid and user_id = '${seed.guest_id}'::uuid;`);
check("marking a thread read records the time", readAt?.marked === true);

/* ----------------------------------------------------------- cleanup --- */

await wipe();
console.log("\n  cleaned up test threads");

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — messaging is not safe.\x1b[0m\n`
    : `\n\x1b[32mMessaging works: threads real, redaction enforced, outsiders shut out.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

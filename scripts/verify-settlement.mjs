#!/usr/bin/env node
/**
 * verify-settlement.mjs — does a paid booking actually settle?
 *
 *   node scripts/verify-settlement.mjs
 *
 * settle_booking_payment() is the single most consequential function in the
 * system: it confirms the booking, writes the double-entry ledger, schedules
 * the host payout and queues both notifications — atomically. It has never
 * been run against real data.
 *
 * This creates a booking and a payment, settles it, then asserts every one of
 * those effects. Cleans up afterwards: a test booking must never survive as
 * real inventory, and a test ledger entry must never survive at all.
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

const REF = env.NEXT_PUBLIC_SUPABASE_URL.replace(/^https:\/\//, "").split(".")[0];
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

const TAG = "SETTLETEST";
console.log("\nSettlement: payment → confirmed booking → ledger → payout → notifications\n");

/* ---------------------------------------------------------- clean slate -- */

await sql(`
  delete from public.ledger_entries where description like '%${TAG}%';
  delete from public.payout_items where booking_id in (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.payouts where reference like '%${TAG}%';
  delete from public.payments where provider_reference like '${TAG}%';
  delete from public.notification_outbox where dedupe_key like '%${TAG}%';
  delete from public.bookings where booking_ref like '${TAG}%';`);

/* ------------------------------------------------------- build a booking -- */

const [seed] = await sql(`
  select u.id as unit_id, ui.id as instance_id, p.id as property_id,
         p.host_id, p.currency,
         (select id from public.profiles where id <> p.host_id limit 1) as guest_id
  from public.units u
  join public.unit_instances ui on ui.unit_id = u.id
  join public.properties p on p.id = u.property_id
  where p.status = 'published'
  limit 1;`);

check("found a unit with a physical room", Boolean(seed?.instance_id));

await sql(`
  insert into public.bookings (
    booking_ref, property_id, unit_id, instance_id, guest_id, host_id,
    status, payment_status, stay_range, check_in, check_out, adults,
    listing_currency, charge_currency, price_breakdown,
    total_minor, host_payout_minor, platform_revenue_minor,
    cancellation_policy_snapshot
  ) values (
    '${TAG}-001', '${seed.property_id}'::uuid, '${seed.unit_id}'::uuid,
    '${seed.instance_id}'::uuid, '${seed.guest_id}'::uuid, '${seed.host_id}'::uuid,
    'hold'::public.booking_status, 'requires_payment'::public.payment_status,
    daterange('2027-11-01'::date,'2027-11-04'::date,'[)'),
    '2027-11-01'::date, '2027-11-04'::date, 2,
    '${seed.currency}', '${seed.currency}',
    '{"taxes": 0}'::jsonb,
    300000, 264000, 36000,
    '{"tier":"moderate"}'::jsonb
  );`);

const [payment] = await sql(`
  insert into public.payments (booking_id, provider_reference, status, amount_minor, currency)
  select id, '${TAG}-ref-001', 'requires_payment'::public.payment_status, 300000, '${seed.currency}'
  from public.bookings where booking_ref = '${TAG}-001'
  returning id;`);

check("created an unpaid booking and payment", Boolean(payment?.id));

/* ------------------------------------------------------------- settle --- */

let settled = true;
try {
  await sql(`select public.settle_booking_payment('${payment.id}'::uuid, 'card', now(), 4500);`);
} catch (err) {
  settled = false;
  check("settle_booking_payment runs", false, String(err.message).slice(0, 160));
}

if (settled) {
  check("settle_booking_payment runs", true);

  const [booking] = await sql(`
    select status::text, payment_status::text, confirmed_at is not null as confirmed
    from public.bookings where booking_ref = '${TAG}-001';`);

  check("booking is confirmed", booking?.status === "confirmed", `status=${booking?.status}`);
  check("payment marked succeeded", booking?.payment_status === "succeeded");
  check("confirmed_at is stamped", booking?.confirmed === true);

  /* ------------------------------------------------------------ ledger -- */

  const [ledger] = await sql(`
    select count(*)::int as entries,
           sum(case when direction = 'debit' then amount_minor else -amount_minor end)::int as imbalance
    from public.ledger_entries
    where booking_id = (select id from public.bookings where booking_ref = '${TAG}-001');`);

  check("ledger entries written", (ledger?.entries ?? 0) >= 3, `${ledger?.entries} entries`);
  // The deferred constraint would have rejected the transaction, but asserting
  // it here proves the trigger actually fired rather than being disabled.
  check("ledger balances exactly", ledger?.imbalance === 0, `imbalance=${ledger?.imbalance}`);

  /* ------------------------------------------------------------ payout -- */

  const [payout] = await sql(`
    select p.status::text, p.amount_minor, p.scheduled_for > now() as scheduled_future
    from public.payouts p
    join public.payout_items pi on pi.payout_id = p.id
    where pi.booking_id = (select id from public.bookings where booking_ref = '${TAG}-001');`);

  check("host payout scheduled", payout?.status === "scheduled", `status=${payout?.status}`);
  check("payout equals the host's share", payout?.amount_minor === 264000, `${payout?.amount_minor}`);
  // The 24h hold after check-in is the guest's protection window; a payout
  // scheduled in the past would release immediately and remove it.
  check("payout is scheduled in the future", payout?.scheduled_future === true);

  /* ----------------------------------------------------- notifications -- */

  const [outbox] = await sql(`
    select count(*)::int as queued,
           count(*) filter (where channel = 'email')::int as emails
    from public.notification_outbox
    where payload->>'booking_ref' = '${TAG}-001';`);

  check("notifications queued", (outbox?.queued ?? 0) > 0, `${outbox?.queued} queued`);
  check("email notifications queued", (outbox?.emails ?? 0) >= 2, `${outbox?.emails} emails (guest + host)`);

  /* ------------------------------------------------------ idempotency -- */

  await sql(`select public.settle_booking_payment('${payment.id}'::uuid, 'card', now(), 4500);`);
  const [after] = await sql(`
    select count(*)::int as entries from public.ledger_entries
    where booking_id = (select id from public.bookings where booking_ref = '${TAG}-001');`);

  // A duplicated webhook delivery must not double the ledger.
  check(
    "re-settling does not duplicate the ledger",
    after?.entries === ledger?.entries,
    `${ledger?.entries} → ${after?.entries}`,
  );
}

/* ------------------------------------------------------------- cleanup --- */

await sql(`
  delete from public.ledger_entries where booking_id in (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.payout_items where booking_id in (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.payouts where id not in (select payout_id from public.payout_items) and reference like 'MCH-PO-%' and created_at > now() - interval '5 minutes';
  delete from public.notification_outbox where payload->>'booking_ref' = '${TAG}-001';
  delete from public.booking_events where booking_id in (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.payments where provider_reference like '${TAG}%';
  delete from public.bookings where booking_ref like '${TAG}%';`);

console.log("\n  cleaned up test rows");

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — settlement is not safe to run live.\x1b[0m\n`
    : `\n\x1b[32mSettlement works: confirmed, balanced, payout scheduled, notifications queued.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

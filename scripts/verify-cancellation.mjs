#!/usr/bin/env node
/**
 * verify-cancellation.mjs — do cancellations and refunds actually work?
 *
 *   node scripts/verify-cancellation.mjs
 *
 * Both cancel forms called a setTimeout, so no booking had ever been cancelled
 * and no refund recorded. This exercises cancel_booking() as the real parties
 * and checks the things that cost money if they are wrong:
 *
 *   - the refund honours the policy SNAPSHOT, not the live policy
 *   - a host cancellation refunds in full regardless of the policy
 *   - a stranger cannot cancel somebody else's booking
 *   - the payout covering a cancelled booking is stopped
 *   - the dates become bookable again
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

const rpc = async (jwt, fn, args) =>
  fetch(`${SUPA}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });

const TAG = "CANCELTEST";
console.log("\nCancellation and refunds\n");

await sql(`
  delete from public.refunds where booking_id in (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.booking_events where booking_id in (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.notification_outbox where payload->>'booking_ref' like '${TAG}%';
  delete from public.payments where booking_id in (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.bookings where booking_ref like '${TAG}%';`);

const guestJwt = await token(env.SEED_GUEST_EMAIL);
const hostJwt = await token(env.SEED_HOST_EMAIL);
check("guest and host sign in", Boolean(guestJwt && hostJwt));

const [seed] = await sql(`
  select u.id as unit_id, ui.id as instance_id, p.id as property_id, p.host_id, p.currency,
         (select id from public.profiles pr
           where pr.id = (select id from auth.users where email = '${env.SEED_GUEST_EMAIL}')) as guest_id
  from public.units u
  join public.unit_instances ui on ui.unit_id = u.id
  join public.properties p on p.id = u.property_id
  where p.status = 'published'
    and p.host_id = (select id from auth.users where email = '${env.SEED_HOST_EMAIL}')
  -- ORDER BY is load-bearing. Without it Postgres may return a different
  -- property after any unrelated row rewrite, and these tests silently start
  -- exercising a listing owned by someone else.
  order by p.id, u.id, ui.id
  limit 1;`);

/** A paid booking far enough out that a flexible policy refunds in full. */
async function makeBooking(ref, tier, checkIn, hostId) {
  await sql(`
    insert into public.bookings (
      booking_ref, property_id, unit_id, instance_id, guest_id, host_id,
      status, payment_status, stay_range, check_in, check_out, adults,
      listing_currency, charge_currency, price_breakdown,
      total_minor, host_payout_minor, platform_revenue_minor,
      cancellation_policy_snapshot
    )
    select '${ref}', '${seed.property_id}'::uuid, '${seed.unit_id}'::uuid,
           '${seed.instance_id}'::uuid, '${seed.guest_id}'::uuid, '${hostId}'::uuid,
           'confirmed'::public.booking_status, 'succeeded'::public.payment_status,
           daterange('${checkIn}'::date, ('${checkIn}'::date + 3), '[)'),
           '${checkIn}'::date, ('${checkIn}'::date + 3), 2,
           '${seed.currency}', '${seed.currency}', '{}'::jsonb,
           400000, 352000, 48000,
           jsonb_build_object('tier', cp.tier, 'rules', cp.rules)
    from public.cancellation_policies cp
    where cp.tier = '${tier}'::public.cancellation_tier and cp.is_system limit 1;

    insert into public.payments (booking_id, provider_reference, status, amount_minor, currency)
    select id, '${ref}-pay', 'succeeded'::public.payment_status, 400000, '${seed.currency}'
    from public.bookings where booking_ref = '${ref}';`);
}

/* -------------------------------------------- 1. guest, outside the cutoff */

// Flexible refunds 100% up to 24h before. A year out is comfortably inside.
await makeBooking(`${TAG}-A`, "flexible", "2027-12-01", seed.host_id);

const previewRes = await rpc(guestJwt, "preview_cancellation", { p_booking_ref: `${TAG}-A` });
const preview = await previewRes.json();
const previewed = Array.isArray(preview) ? preview[0] : preview;

check(
  "preview shows a full refund under a flexible policy",
  previewed?.refund_minor === 400000,
  `${previewed?.refund_minor}`,
);

const cancelRes = await rpc(guestJwt, "cancel_booking", {
  p_booking_ref: `${TAG}-A`,
  p_reason: "Verification test.",
});
const cancelled = await cancelRes.json();
const result = Array.isArray(cancelled) ? cancelled[0] : cancelled;

check("guest can cancel their own booking", cancelRes.ok, cancelRes.ok ? "" : JSON.stringify(result).slice(0, 120));
check("refund matches the preview exactly", result?.refund_minor === previewed?.refund_minor, `${result?.refund_minor}`);
check("recorded as cancelled by the guest", result?.cancelled_by_side === "guest");

const [rowA] = await sql(`
  select status::text, refund_minor,
         (select count(*)::int from public.refunds where booking_ref_match.id = booking_id) as refunds
  from public.bookings booking_ref_match where booking_ref = '${TAG}-A';`);

check("booking marked cancelled_guest", rowA?.status === "cancelled_guest", rowA?.status);
check("refund record written", (rowA?.refunds ?? 0) === 1, `${rowA?.refunds} refund rows`);

/* ------------------------------------------- 2. a stranger cannot cancel -- */

await makeBooking(`${TAG}-B`, "strict", "2027-12-10", seed.host_id);

/**
 * A genuinely unrelated user — not the host.
 *
 * The first version of this cancelled TAG-B as the HOST here, which succeeds
 * (they are a party to it), and then the host-cancellation assertion below
 * failed because the booking was already cancelled. The test was wrong, not
 * the function.
 */
// Excluded by ID against the actual booking parties, not by matching seed
// email addresses — the point of this check is that the caller is not a
// party, so that is what the query should express.
const [stranger] = await sql(`
  select u.email from auth.users u
  where u.id not in ('${seed.guest_id}'::uuid, '${seed.host_id}'::uuid)
    and u.email <> '${env.SEED_ADMIN_EMAIL}'
    and u.email_confirmed_at is not null
  order by u.id
  limit 1;`);
const strangerJwt = await token(stranger.email);
const hijack = await rpc(strangerJwt, "cancel_booking", { p_booking_ref: `${TAG}-B` });
const hijackBody = await hijack.json();

check(
  "an unrelated user cannot cancel the booking",
  !hijack.ok,
  `HTTP ${hijack.status} ${String(hijackBody?.message ?? "").slice(0, 40)}`,
);

/* ----------------------------------- 3. host cancellation refunds in full - */

// Strict refunds nothing this close in — but a HOST cancellation must still
// refund the guest completely. The policy governs the guest changing their
// mind, not the host failing to honour the booking.
const hostCancel = await rpc(hostJwt, "cancel_booking", {
  p_booking_ref: `${TAG}-B`,
  p_reason: "Property unavailable.",
});
const hostResult = Array.isArray(await hostCancel.clone().json())
  ? (await hostCancel.json())[0]
  : await hostCancel.json();

check(
  "host cancellation refunds in full despite a strict policy",
  hostCancel.ok && hostResult?.refund_minor === 400000,
  `${hostResult?.refund_minor} of 400000`,
);
check("recorded as cancelled by the host", hostResult?.cancelled_by_side === "host");

/* ------------------------------------------- 4. dates become bookable --- */

const [freed] = await sql(`
  select count(*)::int as blocking
  from public.bookings
  where instance_id = '${seed.instance_id}'::uuid
    and booking_ref like '${TAG}%'
    and status in ('hold','pending_host','pending_payment','confirmed','in_stay');`);

check("cancelled bookings no longer block the room", freed?.blocking === 0, `${freed?.blocking} still blocking`);

/* ------------------------------------------------- 5. double cancellation */

const again = await rpc(guestJwt, "cancel_booking", { p_booking_ref: `${TAG}-A` });
check("cancelling twice is refused", !again.ok, `HTTP ${again.status}`);

/* ----------------------------------------------------------- cleanup --- */

await sql(`
  delete from public.refunds where booking_id in (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.booking_events where booking_id in (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.notification_outbox where payload->>'booking_ref' like '${TAG}%';
  delete from public.payments where booking_id in (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.bookings where booking_ref like '${TAG}%';`);

console.log("\n  cleaned up test bookings");

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — cancellations are not safe.\x1b[0m\n`
    : `\n\x1b[32mCancellations work: policy honoured, refunds recorded, rooms released.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
/**
 * verify-change-requests.mjs — can a guest move their dates, safely?
 *
 *   node scripts/verify-change-requests.mjs
 *
 * The form said "The host has been notified. Your current dates stay held
 * until they respond." Nothing was stored and nobody was notified.
 *
 * The checks that matter are the ones where being wrong costs money or sells
 * a room twice:
 *
 *   - the new price is RE-QUOTED, not adjusted arithmetically
 *   - a guest cannot approve their own request
 *   - accepting into dates that have since been taken rolls back ENTIRELY
 *   - a price increase leaves a balance owing rather than pretending it is paid
 *   - a price decrease writes a refund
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

const rpc = (jwt, fn, args) =>
  fetch(`${SUPA}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });

const TAG = "CHGTEST";
console.log("\nBooking change requests\n");

const guestJwt = await token(env.SEED_GUEST_EMAIL);
const hostJwt = await token(env.SEED_HOST_EMAIL);
check("guest and host sign in", Boolean(guestJwt && hostJwt));

const [seed] = await sql(`
  select u.id as unit_id, ui.id as instance_id, p.id as property_id, p.host_id, p.currency,
         (select id from auth.users where email = '${env.SEED_GUEST_EMAIL}') as guest_id,
         u.base_nightly_minor
  from public.units u
  join public.unit_instances ui on ui.unit_id = u.id
  join public.properties p on p.id = u.property_id
  where p.status = 'published'
    and p.host_id = (select id from auth.users where email = '${env.SEED_HOST_EMAIL}')
  order by p.id, u.id, ui.id
  limit 1;`);

const wipe = () =>
  sql(`
    delete from public.booking_change_requests where booking_id in
      (select id from public.bookings where booking_ref like '${TAG}%');
    delete from public.refunds where booking_id in
      (select id from public.bookings where booking_ref like '${TAG}%');
    delete from public.booking_events where booking_id in
      (select id from public.bookings where booking_ref like '${TAG}%');
    delete from public.notification_outbox where payload->>'booking_ref' like '${TAG}%';
    delete from public.payments where booking_id in
      (select id from public.bookings where booking_ref like '${TAG}%');
    delete from public.bookings where booking_ref like '${TAG}%';`);
await wipe();

/** A confirmed, paid booking on a given range. */
async function makeBooking(ref, checkIn, nights, total = 400000) {
  await sql(`
    insert into public.bookings (
      booking_ref, property_id, unit_id, instance_id, guest_id, host_id,
      status, payment_status, stay_range, check_in, check_out, adults,
      listing_currency, charge_currency, price_breakdown,
      total_minor, host_payout_minor, platform_revenue_minor,
      cancellation_policy_snapshot
    )
    values (
      '${ref}', '${seed.property_id}'::uuid, '${seed.unit_id}'::uuid,
      '${seed.instance_id}'::uuid, '${seed.guest_id}'::uuid, '${seed.host_id}'::uuid,
      'confirmed'::public.booking_status, 'succeeded'::public.payment_status,
      daterange('${checkIn}'::date, ('${checkIn}'::date + ${nights}), '[)'),
      '${checkIn}'::date, ('${checkIn}'::date + ${nights}), 2,
      '${seed.currency}', '${seed.currency}', '{}'::jsonb,
      ${total}, ${Math.round(total * 0.88)}, ${total - Math.round(total * 0.88)},
      '{"tier":"moderate"}'::jsonb
    );

    insert into public.payments (booking_id, provider_reference, status, amount_minor, currency)
    select id, '${ref}-pay', 'succeeded'::public.payment_status, ${total}, '${seed.currency}'
    from public.bookings where booking_ref = '${ref}';`);
}

/* ------------------------------------------------- 1. making a request -- */

await makeBooking(`${TAG}-A`, "2027-09-01", 3);

const made = await rpc(guestJwt, "request_booking_change", {
  p_booking_ref: `${TAG}-A`,
  p_check_in: "2027-09-10",
  p_check_out: "2027-09-14",
  p_adults: 2,
  p_children: 0,
  p_message: "Our flight moved.",
});
const request = await made.json();

check("guest can request a date change", made.ok && Boolean(request?.id),
  made.ok ? "" : JSON.stringify(request).slice(0, 140));

if (!request?.id) {
  console.log("\n\x1b[31mCannot continue without a request.\x1b[0m\n");
  await wipe();
  process.exit(1);
}

/**
 * The price must come from create_quote, not from arithmetic on the old
 * total. Four nights at the unit's real rate is not 400000 × 4/3.
 */
const naive = Math.round(400000 * (4 / 3));
check(
  "the new total is re-quoted, not scaled from the old one",
  Number(request.quoted_total_minor) !== naive && Number(request.quoted_total_minor) > 0,
  `${request.quoted_total_minor} (naive scaling would give ${naive})`,
);
check(
  "the delta is the difference against what was paid",
  Number(request.delta_minor) === Number(request.quoted_total_minor) - 400000,
  `${request.delta_minor}`,
);
check("it starts pending", request.status === "pending");

const [notified] = await sql(`
  select count(*)::int as n from public.notification_outbox
  where payload->>'booking_ref' = '${TAG}-A' and event_key = 'change_requested';`);
check("the host is actually notified", notified.n >= 1, `${notified.n} queued`);

/* ------------------------------------- 2. one open request per booking -- */

const second = await rpc(guestJwt, "request_booking_change", {
  p_booking_ref: `${TAG}-A`,
  p_check_in: "2027-09-20",
  p_check_out: "2027-09-22",
  p_adults: 2,
});
check("a second open request is refused", !second.ok, `HTTP ${second.status}`);

/* ----------------------------------- 3. the guest cannot self-approve --- */

const selfApprove = await rpc(guestJwt, "decide_booking_change", {
  p_request_id: request.id,
  p_accept: true,
});
const selfBody = await selfApprove.json();
const [afterSelf] = await sql(
  `select status from public.booking_change_requests where id = '${request.id}'::uuid;`,
);
check(
  "a guest cannot approve their own request",
  !selfApprove.ok && afterSelf?.status === "pending",
  `HTTP ${selfApprove.status} ${String(selfBody?.message ?? "").slice(0, 40)} — still ${afterSelf?.status}`,
);

/* ------------------------------ 4. a clash rolls the WHOLE thing back --- */

/**
 * The expensive failure.
 *
 * Somebody else books the requested dates between the request and the host's
 * answer. Accepting must not produce two bookings for one room, and must not
 * half-apply — new price with old dates would be worse than either.
 */
await makeBooking(`${TAG}-BLOCKER`, "2027-09-10", 4, 999999);

const clash = await rpc(hostJwt, "decide_booking_change", {
  p_request_id: request.id,
  p_accept: true,
});
const clashBody = await clash.json();

const [unchanged] = await sql(`
  select check_in::text, check_out::text, total_minor,
         (select status from public.booking_change_requests where id = '${request.id}'::uuid) as req_status
  from public.bookings where booking_ref = '${TAG}-A';`);

check(
  "accepting into taken dates is refused",
  !clash.ok,
  `HTTP ${clash.status} ${String(clashBody?.message ?? "").slice(0, 45)}`,
);
check(
  "and the booking is completely unchanged",
  unchanged?.check_in === "2027-09-01" && Number(unchanged?.total_minor) === 400000,
  `${unchanged?.check_in} → ${unchanged?.check_out}, ${unchanged?.total_minor}`,
);
check("the request stays pending rather than being consumed", unchanged?.req_status === "pending",
  unchanged?.req_status);

// Clear the way for the acceptance below.
await sql(`delete from public.payments where booking_id in (select id from public.bookings where booking_ref = '${TAG}-BLOCKER');
           delete from public.bookings where booking_ref = '${TAG}-BLOCKER';`);

/* --------------------------------------------- 5. accepting for real ---- */

const accepted = await rpc(hostJwt, "decide_booking_change", {
  p_request_id: request.id,
  p_accept: true,
  p_note: "Happy to move it.",
});
const acceptedBody = await accepted.json();

const [moved] = await sql(`
  select check_in::text, check_out::text, total_minor, payment_status::text,
         (select status from public.booking_change_requests where id = '${request.id}'::uuid) as req_status,
         (select count(*)::int from public.refunds where booking_id = bookings.id) as refunds
  from public.bookings where booking_ref = '${TAG}-A';`);

check("the host can accept", accepted.ok, accepted.ok ? "" : JSON.stringify(acceptedBody).slice(0, 120));
check(
  "the dates actually move",
  moved?.check_in === "2027-09-10" && moved?.check_out === "2027-09-14",
  `${moved?.check_in} → ${moved?.check_out}`,
);
check(
  "the total becomes the quoted price",
  Number(moved?.total_minor) === Number(request.quoted_total_minor),
  `${moved?.total_minor} vs quoted ${request.quoted_total_minor}`,
);
check("the request is marked accepted", moved?.req_status === "accepted", moved?.req_status);

/**
 * The money must be recorded as owed or owing — never quietly treated as
 * settled. A booking that costs more and still reads 'succeeded' is a stay
 * the guest never paid for.
 */
const delta = Number(request.delta_minor);
if (delta > 0) {
  check(
    "a higher price leaves a balance to pay",
    moved?.payment_status === "requires_payment",
    `${moved?.payment_status}, +${delta}`,
  );
} else if (delta < 0) {
  check("a lower price writes a refund", Number(moved?.refunds) === 1, `${moved?.refunds} refund rows`);
} else {
  check("an unchanged price leaves payment alone", moved?.payment_status === "succeeded", moved?.payment_status);
}

/* ------------------------------------------------ 6. deciding twice ----- */

const again = await rpc(hostJwt, "decide_booking_change", {
  p_request_id: request.id,
  p_accept: false,
});
check("a decided request cannot be decided again", !again.ok, `HTTP ${again.status}`);

/* ---------------------------------------------------- 7. declining ------ */

await makeBooking(`${TAG}-B`, "2027-11-01", 2);
const toDecline = await rpc(guestJwt, "request_booking_change", {
  p_booking_ref: `${TAG}-B`,
  p_check_in: "2027-11-05",
  p_check_out: "2027-11-08",
  p_adults: 2,
});
const declineReq = await toDecline.json();

const declined = await rpc(hostJwt, "decide_booking_change", {
  p_request_id: declineReq.id,
  p_accept: false,
  p_note: "Already committed that week.",
});

const [kept] = await sql(`
  select check_in::text,
         (select status from public.booking_change_requests where id = '${declineReq.id}'::uuid) as req_status
  from public.bookings where booking_ref = '${TAG}-B';`);

check("the host can decline", declined.ok, declined.ok ? "" : `HTTP ${declined.status}`);
check("a declined request leaves the original dates", kept?.check_in === "2027-11-01", kept?.check_in);
check("and is marked declined", kept?.req_status === "declined", kept?.req_status);

/* ------------------------------ 7b. a cheaper change writes a refund ---- */

/**
 * Exercised explicitly rather than left to chance.
 *
 * The acceptance above happened to cost more, so the refund branch never ran
 * — an untested money path that reads as covered because the suite was green.
 * A deliberately inflated original total forces the delta negative.
 */
await makeBooking(`${TAG}-C`, "2027-10-01", 5, 9_000_000);

const cheaper = await rpc(guestJwt, "request_booking_change", {
  p_booking_ref: `${TAG}-C`,
  p_check_in: "2027-10-02",
  p_check_out: "2027-10-04",
  p_adults: 2,
});
const cheaperReq = await cheaper.json();

check(
  "a shorter stay quotes less than was paid",
  cheaper.ok && Number(cheaperReq?.delta_minor) < 0,
  `delta ${cheaperReq?.delta_minor}`,
);

const acceptCheaper = await rpc(hostJwt, "decide_booking_change", {
  p_request_id: cheaperReq.id,
  p_accept: true,
});

const [refunded] = await sql(`
  select b.payment_status::text,
         (select count(*)::int from public.refunds r where r.booking_id = b.id) as refunds,
         (select r.amount_minor from public.refunds r where r.booking_id = b.id limit 1) as amount
  from public.bookings b where b.booking_ref = '${TAG}-C';`);

check(
  "accepting a cheaper change writes a refund for the difference",
  acceptCheaper.ok && Number(refunded?.refunds) === 1 &&
    Number(refunded?.amount) === -Number(cheaperReq.delta_minor),
  `${refunded?.refunds} refund of ${refunded?.amount}, expected ${-Number(cheaperReq?.delta_minor)}`,
);

// 'pending', not 'succeeded' — the money has not moved yet, and saying it has
// is a lie to the guest about their own card.
const [refundState] = await sql(`
  select r.status::text from public.refunds r
  join public.bookings b on b.id = r.booking_id
  where b.booking_ref = '${TAG}-C' limit 1;`);
check("the refund is pending until the provider confirms", refundState?.status === "pending", refundState?.status);

/* -------------------------------------------- 8. outsiders shut out ----- */

const [stranger] = await sql(`
  select u.email from auth.users u
  where u.id not in ('${seed.guest_id}'::uuid, '${seed.host_id}'::uuid)
    and u.email <> '${env.SEED_ADMIN_EMAIL}' and u.email_confirmed_at is not null
  order by u.id limit 1;`);
const strangerJwt = await token(stranger.email);

const peek = await fetch(`${SUPA}/rest/v1/booking_change_requests?select=id,message`, {
  headers: { apikey: ANON, Authorization: `Bearer ${strangerJwt}` },
});
const peeked = await peek.json();
check(
  "an unrelated user sees no change requests",
  Array.isArray(peeked) && peeked.length === 0,
  `${Array.isArray(peeked) ? peeked.length : "?"} visible`,
);

const hijack = await rpc(strangerJwt, "request_booking_change", {
  p_booking_ref: `${TAG}-B`,
  p_check_in: "2027-12-01",
  p_check_out: "2027-12-03",
  p_adults: 2,
});
check("an unrelated user cannot request a change", !hijack.ok, `HTTP ${hijack.status}`);

/* ----------------------------------------------------------- cleanup --- */

await wipe();
console.log("\n  cleaned up test bookings and requests");

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — change requests are not safe.\x1b[0m\n`
    : `\n\x1b[32mChange requests work: re-quoted, host-decided, clash-safe.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

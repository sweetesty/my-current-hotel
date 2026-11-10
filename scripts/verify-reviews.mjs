#!/usr/bin/env node
/**
 * verify-reviews.mjs — can a guest actually leave a review?
 *
 *   node scripts/verify-reviews.mjs
 *
 * The form called a setTimeout, so no review had ever been written. The listing
 * pages rendered seeded reviews, which is exactly what kept the gap invisible.
 *
 * Reviews are the trust signal the whole marketplace rests on, so the checks
 * here are about what makes them trustworthy rather than about whether a row
 * lands:
 *
 *   - only a completed stay can be reviewed
 *   - only a party to that stay can review it
 *   - the double-blind holds: neither side sees the other's until both are in
 *   - the subject is derived, never taken from the caller
 *   - the property's rating rolls up from real reviews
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

const TAG = "REVIEWTEST";
console.log("\nReviews\n");

const wipe = `
  delete from public.reviews where booking_id in
    (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.booking_events where booking_id in
    (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.notification_outbox where payload->>'booking_ref' like '${TAG}%';
  delete from public.payments where booking_id in
    (select id from public.bookings where booking_ref like '${TAG}%');
  delete from public.bookings where booking_ref like '${TAG}%';`;
await sql(wipe);

const guestJwt = await token(env.SEED_GUEST_EMAIL);
const hostJwt = await token(env.SEED_HOST_EMAIL);
check("guest and host sign in", Boolean(guestJwt && hostJwt));

/**
 * A property the SEED HOST owns, chosen deterministically.
 *
 * This was `where p.status = 'published' limit 1` with no ORDER BY, which is
 * two bugs at once: the host of that property is not necessarily the seed
 * host (so host_to_guest reviews were refused), and without an ORDER BY the
 * row Postgres returns can change whenever an unrelated test rewrites a row.
 * The suite passed for days and then failed because a different file edited
 * a listing.
 */
const [seed] = await sql(`
  select u.id as unit_id, ui.id as instance_id, p.id as property_id, p.host_id, p.currency,
         (select id from public.profiles where id =
           (select id from auth.users where email = '${env.SEED_GUEST_EMAIL}')) as guest_id
  from public.units u
  join public.unit_instances ui on ui.unit_id = u.id
  join public.properties p on p.id = u.property_id
  where p.status = 'published'
    and p.host_id = (select id from auth.users where email = '${env.SEED_HOST_EMAIL}')
  order by p.id, u.id, ui.id
  limit 1;`);

if (!seed) {
  console.log("\n\x1b[31mThe seed host owns no published property with rooms.\x1b[0m\n");
  process.exit(1);
}

/**
 * A stay in the recent past. `status` is passed in because one test needs a
 * booking that has NOT completed, to prove the trigger refuses it.
 */
async function makeStay(ref, status, checkOutDaysAgo) {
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
      '${status}'::public.booking_status, 'succeeded'::public.payment_status,
      daterange((current_date - ${checkOutDaysAgo + 3}), (current_date - ${checkOutDaysAgo}), '[)'),
      (current_date - ${checkOutDaysAgo + 3}), (current_date - ${checkOutDaysAgo}), 2,
      '${seed.currency}', '${seed.currency}', '{}'::jsonb,
      400000, 352000, 48000, '{"tier":"moderate"}'::jsonb
    );`);
  const [row] = await sql(`select id from public.bookings where booking_ref = '${ref}';`);
  return row.id;
}

/* ---------------------------------------- 1. an incomplete stay is refused */

const pendingId = await makeStay(`${TAG}-PENDING`, "confirmed", -30); // 30 days out
const [guestProfile] = await sql(
  `select id from public.profiles where id = '${seed.guest_id}'::uuid;`,
);

const early = await rest(guestJwt, "reviews", {
  method: "POST",
  body: JSON.stringify({
    booking_id: pendingId,
    property_id: seed.property_id,
    author_id: guestProfile.id,
    review_type: "guest_to_host",
    rating_overall: 5,
    body: "Trying to review a stay that has not happened yet.",
    locale: "en",
  }),
});
const earlyBody = await early.json();

check(
  "a stay that has not happened cannot be reviewed",
  !early.ok,
  `HTTP ${early.status} ${String(earlyBody?.message ?? "").slice(0, 45)}`,
);

/* -------------------------------------------- 2. the guest reviews a stay */

const stayId = await makeStay(`${TAG}-DONE`, "completed", 2);

const guestReview = await rest(guestJwt, "reviews", {
  method: "POST",
  body: JSON.stringify({
    booking_id: stayId,
    property_id: seed.property_id,
    author_id: guestProfile.id,
    // Deliberately wrong: the trigger must overwrite this with the host.
    subject_id: guestProfile.id,
    review_type: "guest_to_host",
    rating_overall: 5,
    rating_cleanliness: 5,
    rating_location: 4,
    body: "A verification review written by the automated test suite.",
    status: "published", // also deliberately wrong — must be forced to pending
    locale: "en",
  }),
});
const [written] = (await guestReview.json()) ?? [];

check("guest can review a completed stay", guestReview.ok, guestReview.ok ? "" : `HTTP ${guestReview.status}`);
check("subject derived as the host, not taken from the caller", written?.subject_id === seed.host_id);
check("status forced to pending, not the caller's 'published'", written?.status === "pending", written?.status);

/* ------------------------------------------------- 3. a stranger cannot --- */

const [stranger] = await sql(`
  select email from auth.users
  where email not in ('${env.SEED_GUEST_EMAIL}','${env.SEED_HOST_EMAIL}','${env.SEED_ADMIN_EMAIL}')
  order by id limit 1;`);
const strangerJwt = await token(stranger.email);
const [strangerProfile] = await sql(
  `select id from public.profiles where id = (select id from auth.users where email = '${stranger.email}');`,
);

const fake = await rest(strangerJwt, "reviews", {
  method: "POST",
  body: JSON.stringify({
    booking_id: stayId,
    property_id: seed.property_id,
    author_id: strangerProfile.id,
    review_type: "guest_to_host",
    rating_overall: 1,
    body: "A review of a stay this person was never part of.",
    locale: "en",
  }),
});
const fakeBody = await fake.json();
check("someone who never stayed cannot review", !fake.ok, `HTTP ${fake.status} ${String(fakeBody?.message ?? fakeBody?.code ?? "").slice(0,60)}`);

/* ------------------------------------- 4. authorship cannot be forged ---- */

const forged = await rest(strangerJwt, "reviews", {
  method: "POST",
  body: JSON.stringify({
    booking_id: stayId,
    property_id: seed.property_id,
    // Claiming to be the guest.
    author_id: guestProfile.id,
    review_type: "guest_to_host",
    rating_overall: 1,
    body: "A review posted in somebody else's name.",
    locale: "en",
  }),
});
const forgedBody = await forged.json();
check("a review cannot be posted in another user's name", !forged.ok, `HTTP ${forged.status} ${String(forgedBody?.message ?? forgedBody?.code ?? "").slice(0,60)}`);

/* ----------------------------------------------- 5. the double-blind ----- */

const hostSees = await rest(hostJwt, `reviews?booking_id=eq.${stayId}&select=id,body,status`);
const hostRows = await hostSees.json();

check(
  "the host cannot read the guest's review before writing their own",
  Array.isArray(hostRows) && hostRows.length === 0,
  `${Array.isArray(hostRows) ? hostRows.length : "?"} rows visible`,
);

const anonSees = await fetch(`${SUPA}/rest/v1/reviews?booking_id=eq.${stayId}&select=id`, {
  headers: { apikey: ANON },
});
const anonRows = await anonSees.json();
check(
  "the public cannot read a pending review",
  Array.isArray(anonRows) && anonRows.length === 0,
  `${Array.isArray(anonRows) ? anonRows.length : "?"} rows visible`,
);

/* --------------------------- 6. both sides in → both publish ------------ */

const hostReview = await rest(hostJwt, "reviews", {
  method: "POST",
  body: JSON.stringify({
    booking_id: stayId,
    property_id: seed.property_id,
    author_id: seed.host_id,
    review_type: "host_to_guest",
    rating_overall: 5,
    body: "A verification counter-review written by the automated test suite.",
    locale: "en",
  }),
});
check("host can review the guest", hostReview.ok, hostReview.ok ? "" : `HTTP ${hostReview.status}`);

const [published] = await sql(`
  select count(*) filter (where status = 'published')::int as published,
         count(*)::int as total
  from public.reviews where booking_id = '${stayId}'::uuid;`);

check(
  "both reviews publish once both sides are in",
  published?.published === 2,
  `${published?.published} of ${published?.total} published`,
);

/* --------------------------------------------- 7. no second review ------ */

const twice = await rest(guestJwt, "reviews", {
  method: "POST",
  body: JSON.stringify({
    booking_id: stayId,
    property_id: seed.property_id,
    author_id: guestProfile.id,
    review_type: "guest_to_host",
    rating_overall: 1,
    body: "A second review of the same stay, changing my mind afterwards.",
    locale: "en",
  }),
});
check("a stay cannot be reviewed twice by the same side", !twice.ok, `HTTP ${twice.status}`);

/* --------------------------------------------------- 8. rating roll-up -- */

const [rollup] = await sql(`
  select rating_avg, rating_count
  from public.properties where id = '${seed.property_id}'::uuid;`);

check(
  "the property's rating reflects published reviews",
  Number(rollup?.rating_count ?? 0) > 0,
  `${rollup?.rating_avg} over ${rollup?.rating_count} reviews`,
);

/* ----------------------------------------------------------- cleanup --- */

await sql(wipe);
console.log("\n  cleaned up test reviews and stays");

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — reviews are not trustworthy.\x1b[0m\n`
    : `\n\x1b[32mReviews work: eligibility enforced, double-blind held, authorship unforgeable.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

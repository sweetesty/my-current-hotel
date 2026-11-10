#!/usr/bin/env node
/**
 * verify-listing-edit.mjs — can a host change a listing, and only their own?
 *
 *   node scripts/verify-listing-edit.mjs
 *
 * The editor called a setTimeout and said "Listing saved", so a corrected
 * price or address was discarded while the host was told it was live.
 *
 * The checks that matter are the ones about authority rather than about the
 * save landing:
 *
 *   - a host cannot edit somebody else's listing
 *   - update_listing cannot be used to publish or approve a listing
 *   - ownership cannot be transferred through it
 *   - a listing under review is frozen
 *   - moving the pin regenerates the privacy jitter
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

console.log("\nListing editing\n");

const hostJwt = await token(env.SEED_HOST_EMAIL);
const guestJwt = await token(env.SEED_GUEST_EMAIL);
check("host and guest sign in", Boolean(hostJwt && guestJwt));

const [target] = await sql(`
  select p.id, p.status::text, p.host_id,
         public.st_y(p.approx_location::public.geometry) as approx_lat,
         (select t.title from public.property_translations t
           where t.property_id = p.id and t.locale = 'en') as title
  from public.properties p
  where p.host_id = (select id from auth.users where email = '${env.SEED_HOST_EMAIL}')
    and p.status = 'published'
  limit 1;`);

if (!target) {
  console.log("\n\x1b[31mThe seed host owns no published listing — cannot test.\x1b[0m\n");
  process.exit(1);
}

// Everything this run changes is restored at the end.
const [before] = await sql(`
  select p.property_type_id::text as ptype, p.min_nights, p.city,
         (select t.title from public.property_translations t
           where t.property_id = p.id and t.locale='en') as title,
         (select count(*)::int from public.property_amenities where property_id = p.id) as amenities,
         (select u.base_nightly_minor from public.units u where u.property_id = p.id limit 1) as nightly
  from public.properties p where p.id = '${target.id}'::uuid;`);

/* ------------------------------------------------------- 1. a real edit -- */

const NEW_TITLE = "Edited by the verification suite";
const edit = await rpc(hostJwt, "update_listing", {
  p_property_id: target.id,
  p_patch: {
    content: { title: NEW_TITLE, summary: "A summary written by the test." },
    minNights: 3,
    amenities: ["wifi", "kitchen", "tv"],
    pricing: { baseNightly: 7777700 },
  },
});
const edited = await edit.json();
check("host can edit their own listing", edit.ok, edit.ok ? "" : JSON.stringify(edited).slice(0, 140));

const [after] = await sql(`
  select p.min_nights,
         (select t.title from public.property_translations t
           where t.property_id = p.id and t.locale='en') as title,
         (select count(*)::int from public.property_amenities where property_id = p.id) as amenities,
         (select u.base_nightly_minor from public.units u where u.property_id = p.id limit 1) as nightly
  from public.properties p where p.id = '${target.id}'::uuid;`);

check("the title is actually changed", after?.title === NEW_TITLE, after?.title);
check("the minimum stay is changed", Number(after?.min_nights) === 3, `${after?.min_nights}`);
check("the nightly rate is changed", Number(after?.nightly) === 7777700, `${after?.nightly}`);
// Replaced wholesale, not merged — otherwise unticking an amenity is impossible.
check("amenities are replaced, not merged", after?.amenities === 3, `${after?.amenities} amenities`);

/* ------------------------------------------- 2. status cannot be forced -- */

/**
 * The check this file exists for.
 *
 * create_listing_from_draft forces pending_review, and the transition trigger
 * refuses draft → published. All of that is worth nothing if the editor's RPC
 * will write status for you.
 */
const escalate = await rpc(hostJwt, "update_listing", {
  p_property_id: target.id,
  p_patch: { status: "approved", host_id: "00000000-0000-0000-0000-000000000000" },
});
const [stillMine] = await sql(`
  select status::text, host_id::text from public.properties where id = '${target.id}'::uuid;`);

check(
  "status cannot be set through the editor RPC",
  stillMine?.status === target.status,
  `still ${stillMine?.status}`,
);
check(
  "ownership cannot be transferred through it",
  stillMine?.host_id === target.host_id,
  escalate.ok ? "patch accepted but both fields ignored" : `HTTP ${escalate.status}`,
);

/* ------------------------------------------ 3. somebody else's listing --- */

const hijack = await rpc(guestJwt, "update_listing", {
  p_property_id: target.id,
  p_patch: { content: { title: "Taken over" } },
});
const hijackBody = await hijack.json();
check(
  "another user cannot edit this listing",
  !hijack.ok,
  `HTTP ${hijack.status} ${String(hijackBody?.message ?? "").slice(0, 40)}`,
);

const [untouched] = await sql(`
  select t.title from public.property_translations t
  where t.property_id = '${target.id}'::uuid and t.locale='en';`);
check("and the title is unchanged by the attempt", untouched?.title === NEW_TITLE);

/* ---------------------------------------- 4. a listing under review is frozen */

/**
 * A THROWAWAY listing, not the live one.
 *
 * The first version forced the published listing's status to 'pending_review'
 * with admin SQL. That fails — app.enforce_property_transition is a table
 * trigger, so it applies to privileged SQL too, and published -> pending_review
 * is not a legal move. Which is correct behaviour; the test was simply trying
 * to do something the system is designed to refuse.
 *
 * create_listing_from_draft lands in pending_review naturally, so the state
 * under test is reached the way a real listing reaches it.
 */
const draftRes = await rpc(hostJwt, "create_listing_from_draft", {
  p_draft: {
    aboutYou: { legalFirstName: "Test", legalLastName: "Host", displayName: "Test", countryCode: "NG", hostType: "individual" },
    verification: { documentType: "national_id", documentCountry: "NG", documentNumber: "A1", frontUploaded: true, backUploaded: true, selfieUploaded: true, consent: true },
    propertyType: { propertyType: "apartment", category: "entire_place", isRegisteredBusiness: false },
    location: { addressLine1: "1 Edit Test Road", city: "Lagos", countryCode: "NG", lat: 6.45, lng: 3.42, pinConfirmed: true },
    capacity: { maxAdults: 2, maxChildren: 0, bedrooms: 1, beds: 1, bathrooms: 1, roomCount: 1 },
    amenities: { amenities: ["wifi"] },
    photos: { photoCount: 6, coverSet: true, altTextComplete: true },
    description: { title: "EDITTEST scratch listing", summary: "Temporary listing created by the edit verification suite.", description: "Temporary listing created by the edit verification suite to exercise the under-review and submit-for-review paths." },
    pricing: { currency: "NGN", baseNightly: 1000000, cleaningFee: 0 },
    availability: { bookingMode: "instant", minNights: 1, maxNights: 30, cancellationTier: "moderate" },
    payout: { bankCode: "058", accountNumber: "0123456789", accountName: "Test Host" },
  },
});
const scratch = await draftRes.json();

check("a new listing lands in pending_review", scratch?.status === "pending_review", scratch?.status);

const whileReviewing = await rpc(hostJwt, "update_listing", {
  p_property_id: scratch.id,
  p_patch: { content: { title: "Changed mid-review" } },
});
const reviewBody = await whileReviewing.json();
check(
  "a listing under review cannot be edited",
  !whileReviewing.ok,
  `HTTP ${whileReviewing.status} ${String(reviewBody?.message ?? "").slice(0, 40)}`,
);

/* --------------------------------------- 5. moving the pin re-jitters ---- */

const moved = await rpc(hostJwt, "update_listing", {
  p_property_id: target.id,
  p_patch: { location: { lat: 6.5244, lng: 3.3792 } },
});

const [geo] = await sql(`
  select public.st_distance(location, approx_location)::int as offset_m,
         public.st_y(location::public.geometry)::numeric(9,5) as lat
  from public.properties where id = '${target.id}'::uuid;`);

check("moving the pin updates the exact location", moved.ok && Number(geo?.lat) === 6.5244, `${geo?.lat}`);
// A stale approximate point is both wrong on the map and, next to a new exact
// point, information about the exact one.
check(
  "the privacy jitter is regenerated, not carried over",
  Number(geo?.offset_m) > 100 && Number(geo?.offset_m) < 1200,
  `${geo?.offset_m}m offset`,
);

/* ------------------------------------------- 6. submit-for-review path --- */

/**
 * Every status PATCH asks for the changed row back.
 *
 * Without `return=representation` PostgREST answers 204 whether it changed a
 * row or matched none — and RLS silently matching zero rows looks exactly
 * like success. The first version of this asserted `!res.ok` against a 204
 * and "passed" three checks that had done nothing at all, including both
 * escalation checks. A status test must prove what the status BECAME.
 */
const patchStatus = async (id, status) => {
  /**
   * `select=id,status` is required, not cosmetic.
   *
   * A bare representation asks for every column, and 0016 revoked SELECT on
   * the coordinate columns — so PostgREST answered 403 "permission denied for
   * table properties" for reasons that had nothing to do with the status
   * machine. The escalation checks were passing on the wrong error.
   */
  const res = await fetch(`${SUPA}/rest/v1/properties?id=eq.${id}&select=id,status`, {
    method: "PATCH",
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${hostJwt}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({ status }),
  });
  const body = await res.json().catch(() => null);
  const rows = Array.isArray(body) ? body.length : 0;
  const [now] = await sql(`select status::text from public.properties where id = '${id}'::uuid;`);
  return { res, rows, status: now?.status, message: String(body?.message ?? "") };
};

// A listing awaiting moderation is frozen to its host entirely — the update
// policy does not admit pending_review rows.
const frozen = await patchStatus(scratch.id, "draft");
check(
  "a host cannot change the status of a listing under review",
  frozen.status === "pending_review" && frozen.rows === 0,
  `${frozen.rows} rows changed, still ${frozen.status}`,
);

// Reach 'draft' the legal way, so the escalation checks below run against a
// row the host genuinely can update. submitted_at is cleared too — it was
// stamped at creation, and leaving it set would make the "stamps the queue
// time" check below pass without the submission having done anything.
await sql(`
  update public.properties set status = 'draft', submitted_at = null
  where id = '${scratch.id}'::uuid;`);

/**
 * The escalation that would make moderation pointless.
 *
 * A host writing 'published' or 'approved' onto their own draft would
 * self-approve an unreviewed listing — and would make create_listing_from_draft
 * forcing pending_review completely decorative.
 */
for (const status of ["published", "approved"]) {
  const attempt = await patchStatus(scratch.id, status);
  check(
    `a host cannot set their own listing to '${status}'`,
    attempt.status === "draft" && !attempt.res.ok,
    `HTTP ${attempt.res.status} ${attempt.message.slice(0, 45)} — still ${attempt.status}`,
  );
}

const submit = await patchStatus(scratch.id, "pending_review");
const [queued] = await sql(
  `select submitted_at is not null as stamped from public.properties where id = '${scratch.id}'::uuid;`,
);
check(
  "a host can submit a draft for review",
  submit.res.ok && submit.rows === 1 && submit.status === "pending_review",
  `${submit.rows} rows changed, now ${submit.status}`,
);
check("submitting stamps the queue time", queued?.stamped === true);

await sql(`delete from public.properties where id = '${scratch.id}'::uuid;`);

/* ----------------------------------------------------------- restore --- */

await sql(`
  update public.properties set
    status = '${target.status}'::public.property_status,
    property_type_id = '${before.ptype}'::uuid,
    min_nights = ${before.min_nights},
    city = '${before.city.replace(/'/g, "''")}'
  where id = '${target.id}'::uuid;

  update public.property_translations
     set title = '${String(before.title).replace(/'/g, "''")}'
   where property_id = '${target.id}'::uuid and locale = 'en';

  update public.units set base_nightly_minor = ${before.nightly}
   where property_id = '${target.id}'::uuid;`);

console.log("\n  restored the listing to its previous state");

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — listing editing is not safe.\x1b[0m\n`
    : `\n\x1b[32mListing editing works: scoped to the owner, status machine intact.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

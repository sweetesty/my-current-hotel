#!/usr/bin/env node
/**
 * verify-listing-creation.mjs — can a host actually create a listing?
 *
 *   node scripts/verify-listing-creation.mjs
 *
 * Host onboarding collected eleven steps and called a setTimeout, so the
 * platform could not acquire supply at all. This exercises the real RPC as an
 * AUTHENTICATED host over PostgREST and asserts that every one of the six
 * related rows exists — because a listing missing any of them looks fine in
 * the dashboard and cannot be booked.
 *
 * The instances check matters most: their absence is what made the entire
 * seeded catalogue unbookable, and nothing surfaced it until a booking was
 * attempted.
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

const MARKER = "Verification Test Listing";
console.log("\nListing creation, as a real signed-in host\n");

await sql(`
  delete from public.properties p
  using public.property_translations t
  where t.property_id = p.id and t.title = '${MARKER}';`);

/* -------------------------------------------------------------- sign in -- */

const auth = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: ANON, "Content-Type": "application/json" },
  body: JSON.stringify({ email: env.SEED_HOST_EMAIL, password: env.SEED_DEMO_PASSWORD }),
}).then((r) => r.json());

check("host signs in", Boolean(auth.access_token));
if (!auth.access_token) process.exit(1);

const headers = {
  apikey: ANON,
  Authorization: `Bearer ${auth.access_token}`,
  "Content-Type": "application/json",
};

/* --------------------------------------------------------------- draft -- */

const draft = {
  aboutYou: { legalFirstName: "Tunde", legalLastName: "Bakare", displayName: "Tunde", countryCode: "NG", hostType: "individual" },
  verification: { documentType: "national_id", documentCountry: "NG", documentNumber: "A1234567", frontUploaded: true, backUploaded: true, selfieUploaded: true, consent: true },
  propertyType: { propertyType: "apartment", category: "entire_place", isRegisteredBusiness: false },
  location: { addressLine1: "14 Test Close", city: "Lagos", countryCode: "NG", lat: 6.45, lng: 3.42, pinConfirmed: true },
  capacity: { maxAdults: 4, maxChildren: 2, bedrooms: 2, beds: 3, bathrooms: 2, roomCount: 3 },
  amenities: { amenities: ["wifi", "air_conditioning", "kitchen", "washer", "tv"] },
  photos: { photoCount: 8, coverSet: true, altTextComplete: true },
  description: {
    title: MARKER,
    summary: "A verification listing created by the automated test suite to prove the RPC works.",
    description: "This listing exists only to verify that create_listing_from_draft produces a complete, bookable record with every related row present. It is removed immediately afterwards.",
  },
  pricing: { currency: "NGN", baseNightly: 5000000, cleaningFee: 500000, weeklyDiscountPct: 10, monthlyDiscountPct: 20 },
  availability: { bookingMode: "instant", minNights: 1, maxNights: 30, cancellationTier: "moderate" },
  payout: { bankCode: "058", accountNumber: "0123456789", accountName: "Tunde Bakare" },
};

/* -------------------------------------------------------------- create -- */

const res = await fetch(`${SUPA}/rest/v1/rpc/create_listing_from_draft`, {
  method: "POST",
  headers,
  body: JSON.stringify({ p_draft: draft }),
});

const property = await res.json();
check(
  "create_listing_from_draft returns a property",
  res.ok && Boolean(property?.id),
  res.ok ? property.slug : JSON.stringify(property).slice(0, 160),
);

if (property?.id) {
  // pending_review, never published: nothing goes live without a human.
  check("status is pending_review", property.status === "pending_review", property.status);

  const [counts] = await sql(`
    select
      (select count(*) from public.property_translations where property_id = '${property.id}')::int as translations,
      (select count(*) from public.units where property_id = '${property.id}')::int as units,
      (select count(*) from public.unit_instances ui join public.units u on u.id = ui.unit_id
        where u.property_id = '${property.id}')::int as instances,
      (select count(*) from public.property_amenities where property_id = '${property.id}')::int as amenities;`);

  check("translation written", counts.translations === 1);
  check("unit written", counts.units === 1);
  // The gap that made the entire seeded catalogue unbookable.
  check("physical room instances created", counts.instances === 3, `${counts.instances} of 3 rooms`);
  check("amenities linked", counts.amenities === 5, `${counts.amenities} of 5`);

  const [geo] = await sql(`
    select (location is not null) as has_exact,
           (approx_location is not null) as has_approx,
           public.st_distance(location, approx_location)::int as offset_m
    from public.properties where id = '${property.id}';`);

  check("exact location stored", geo.has_exact === true);
  check("approximate location generated", geo.has_approx === true);
  // The jitter is the privacy control; a zero offset would publish the address.
  check("approximate point is genuinely offset", geo.offset_m > 100, `${geo.offset_m}m`);

  /* ------------------------------------------------- the ownership check -- */

  // A listing created by one host must not be editable by another. RLS owns
  // this; asserting it here proves the new rows inherit the policy.
  const guest = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email: env.SEED_GUEST_EMAIL, password: env.SEED_DEMO_PASSWORD }),
  }).then((r) => r.json());

  const hijack = await fetch(`${SUPA}/rest/v1/properties?id=eq.${property.id}`, {
    method: "PATCH",
    headers: { apikey: ANON, Authorization: `Bearer ${guest.access_token}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ status: "published" }),
  });
  const hijacked = await hijack.json();

  check(
    "another user cannot publish this listing",
    !hijack.ok || (Array.isArray(hijacked) && hijacked.length === 0),
    `HTTP ${hijack.status}, ${Array.isArray(hijacked) ? hijacked.length : "?"} rows changed`,
  );

  await sql(`delete from public.properties where id = '${property.id}';`);
  console.log(`\n  cleaned up ${property.slug}`);
}

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — hosts cannot reliably create listings.\x1b[0m\n`
    : `\n\x1b[32mListing creation works: complete, bookable, pending review.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

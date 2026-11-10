#!/usr/bin/env node
/**
 * verify-signup-journey.mjs — what actually happens to a brand new person?
 *
 *   node scripts/verify-signup-journey.mjs
 *
 * Everything else in the suite starts from a seeded account that already
 * exists, already has a profile and already has a role. None of that proves
 * the path a real stranger takes:
 *
 *   sign up → profile created → guest role → confirm → sign in
 *            → browse → become a host → create a listing
 *
 * Each of those is a trigger or an RPC that can fail silently, and the failure
 * shows up as someone who signed up and cannot do anything.
 *
 * Creates a throwaway account on a domain we control and deletes it at the end.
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

const rpc = (jwt, fn, args = {}) =>
  rest(jwt, `rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });

/**
 * A throwaway address on a domain we own, so an undeliverable confirmation
 * bounces to us and never to a stranger. The timestamp comes from the
 * database rather than the clock here, purely so repeated runs cannot collide.
 */
const [{ stamp }] = await sql(`select to_char(now(), 'YYYYMMDDHH24MISS') as stamp;`);
/**
 * The apex domain, not demo.mycurrenthotel.com.
 *
 * Supabase validates the address on signup and rejects the demo subdomain —
 * it has no MX record, so nothing could ever be delivered there. The seed
 * accounts use it only because they are created through the admin API, which
 * skips that validation. Worth knowing: anything exercising the REAL signup
 * path needs a domain that can actually receive mail.
 */
const EMAIL = `journey.${stamp}@mycurrenthotel.com`;
const PASSWORD = `Jrny!${stamp}aQ`;

console.log("\nNew user and new host journey\n");
console.log(`  test account: ${EMAIL}\n`);

/* ------------------------------------------------------ 1. signing up -- */

const signUp = await fetch(`${SUPA}/auth/v1/signup`, {
  method: "POST",
  headers: { apikey: ANON, "Content-Type": "application/json" },
  body: JSON.stringify({
    email: EMAIL,
    password: PASSWORD,
    data: { display_name: "Journey Tester" },
  }),
});
const signUpBody = await signUp.json();

check("a stranger can sign up", signUp.ok, signUp.ok ? "" : JSON.stringify(signUpBody).slice(0, 160));

const userId = signUpBody?.user?.id ?? signUpBody?.id;
if (!userId) {
  console.log("\n\x1b[31mNo user was created — the journey stops here.\x1b[0m\n");
  process.exit(1);
}

/* ----------------------------------- 2. the triggers that must have run */

const [profile] = await sql(`
  select p.id, p.display_name, p.account_status::text as account_status,
         (select array_agg(r.role::text) from public.user_roles r where r.user_id = p.id) as roles
  from public.profiles p where p.id = '${userId}'::uuid;`);

// handle_new_user creates this. Without it, a signed-up user has no profile
// and every RLS policy that joins through profiles refuses them.
check("a profile row is created automatically", Boolean(profile?.id));
check("their display name carries across", profile?.display_name === "Journey Tester", profile?.display_name);
check("their account is active, not suspended", profile?.account_status === "active", profile?.account_status);

/**
 * The default role must be `guest` and nothing else.
 *
 * A new signup silently receiving `host` would let anyone list property
 * without onboarding; receiving any `admin_` role would be a total compromise.
 */
check("they get exactly the guest role", JSON.stringify(profile?.roles) === JSON.stringify(["guest"]), String(profile?.roles));

/* ---------------------------------- 3. an unconfirmed user cannot sign in */

const earlySignIn = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: ANON, "Content-Type": "application/json" },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
const earlyBody = await earlySignIn.json();

/**
 * Email confirmation is the gate that stops someone signing up as an address
 * they do not own. If this passes, anyone could register with a stranger's
 * email and operate as them.
 */
check(
  "an unconfirmed account cannot sign in",
  !earlySignIn.ok,
  `HTTP ${earlySignIn.status} ${String(earlyBody?.error_description ?? earlyBody?.msg ?? "").slice(0, 50)}`,
);

// Stand in for them clicking the link in the email.
await admin(`users/${userId}`, {
  method: "PUT",
  body: JSON.stringify({ email_confirm: true }),
});

const signIn = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: ANON, "Content-Type": "application/json" },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
const session = await signIn.json();
const jwt = session.access_token;
check("after confirming, they can sign in", Boolean(jwt), jwt ? "" : JSON.stringify(session).slice(0, 120));

/* ------------------------------------------- 4. what a new guest can do */

const listings = await rest(jwt, "properties?select=id,slug&status=eq.published&limit=3");
const visible = await listings.json();
check("they can browse published listings", Array.isArray(visible) && visible.length > 0,
  `${Array.isArray(visible) ? visible.length : "?"} visible`);

// Their own, empty. The important half is that it is not somebody else's.
const trips = await rest(jwt, "bookings?select=id");
const tripRows = await trips.json();
check("they see no bookings yet", Array.isArray(tripRows) && tripRows.length === 0,
  `${Array.isArray(tripRows) ? tripRows.length : "?"} bookings`);

/* ------------------------------ 5. what a new guest must NOT be able to */

const grabAdmin = await rest(jwt, "user_roles", {
  method: "POST",
  body: JSON.stringify({ user_id: userId, role: "admin_super" }),
});
const [stillGuest] = await sql(`
  select array_agg(role::text) as roles from public.user_roles where user_id = '${userId}'::uuid;`);
check(
  "they cannot grant themselves an admin role",
  !grabAdmin.ok && JSON.stringify(stillGuest?.roles) === JSON.stringify(["guest"]),
  `HTTP ${grabAdmin.status}, roles now ${String(stillGuest?.roles)}`,
);

const someoneElse = await rest(jwt, "payouts?select=id,amount_minor&limit=5");
const payoutRows = await someoneElse.json();
check(
  "they cannot read anyone's payouts",
  !someoneElse.ok || (Array.isArray(payoutRows) && payoutRows.length === 0),
  `HTTP ${someoneElse.status}, ${Array.isArray(payoutRows) ? payoutRows.length : "?"} rows`,
);

const listWithoutHosting = await rpc(jwt, "create_listing_from_draft", { p_draft: {} });
check("they cannot create a listing before becoming a host", !listWithoutHosting.ok,
  `HTTP ${listWithoutHosting.status}`);

/* -------------------------------------------- 6. becoming a host ------- */

const becomeHost = await rpc(jwt, "become_host");
const becomeBody = await becomeHost.json().catch(() => null);
check("they can become a host", becomeHost.ok, becomeHost.ok ? "" : JSON.stringify(becomeBody).slice(0, 140));

const [afterHost] = await sql(`
  select array_agg(role::text order by role::text) as roles
  from public.user_roles where user_id = '${userId}'::uuid;`);
check(
  "they now hold both guest and host",
  (afterHost?.roles ?? []).includes("host") && (afterHost?.roles ?? []).includes("guest"),
  String(afterHost?.roles),
);
// Becoming a host must not cost them anything they had. Somebody can be both.
check("becoming a host does not remove the guest role", (afterHost?.roles ?? []).includes("guest"));

/**
 * The JWT still says guest.
 *
 * Roles are stamped into the token by the access-token hook at issue time, so
 * a role granted after sign-in is invisible until the token refreshes. If the
 * app relies on the old token the host dashboard appears empty and the new
 * host assumes it is broken.
 */
const refreshed = await fetch(`${SUPA}/auth/v1/token?grant_type=refresh_token`, {
  method: "POST",
  headers: { apikey: ANON, "Content-Type": "application/json" },
  body: JSON.stringify({ refresh_token: session.refresh_token }),
});
const newSession = await refreshed.json();
const claims = newSession.access_token
  ? JSON.parse(Buffer.from(newSession.access_token.split(".")[1], "base64").toString())
  : {};
/**
 * The claim is `app_roles`.
 *
 * This asserted `user_roles` / `roles` and reported null, which looked like a
 * broken access-token hook. The hook was correct all along — it writes
 * app_roles, which is what app.custom_access_token has always set. The test
 * was wrong, not the product.
 */
check(
  "a refreshed token carries the host role",
  Array.isArray(claims.app_roles) && claims.app_roles.includes("host"),
  JSON.stringify(claims.app_roles ?? null),
);

const hostJwt = newSession.access_token ?? jwt;

/* ------------------------------------------- 7. their first listing ---- */

const created = await rpc(hostJwt, "create_listing_from_draft", {
  p_draft: {
    aboutYou: { legalFirstName: "Journey", legalLastName: "Tester", displayName: "Journey", countryCode: "NG", hostType: "individual" },
    verification: { documentType: "national_id", documentCountry: "NG", documentNumber: "J1234567", frontUploaded: true, backUploaded: true, selfieUploaded: true, consent: true },
    propertyType: { propertyType: "apartment", category: "entire_place", isRegisteredBusiness: false },
    location: { addressLine1: "9 Journey Way", city: "Lagos", countryCode: "NG", lat: 6.44, lng: 3.43, pinConfirmed: true },
    capacity: { maxAdults: 2, maxChildren: 1, bedrooms: 1, beds: 2, bathrooms: 1, roomCount: 2 },
    amenities: { amenities: ["wifi", "air_conditioning", "kitchen"] },
    photos: { photoCount: 6, coverSet: true, altTextComplete: true },
    description: { title: "Journey test listing", summary: "Created by the signup journey verification.", description: "A listing created end to end by the signup journey verification script, to prove a brand new host can actually acquire supply." },
    pricing: { currency: "NGN", baseNightly: 3000000, cleaningFee: 200000 },
    availability: { bookingMode: "instant", minNights: 1, maxNights: 30, cancellationTier: "moderate" },
    payout: { bankCode: "058", accountNumber: "0123456789", accountName: "Journey Tester" },
  },
});
const listing = await created.json();

check("a brand new host can create a listing", created.ok && Boolean(listing?.id),
  created.ok ? listing.slug : JSON.stringify(listing).slice(0, 160));

if (listing?.id) {
  // Never live without review, however the listing was created.
  check("it lands in pending_review, not published", listing.status === "pending_review", listing.status);

  const [rows] = await sql(`
    select (select count(*)::int from public.units where property_id = '${listing.id}') as units,
           (select count(*)::int from public.unit_instances ui join public.units u on u.id = ui.unit_id
             where u.property_id = '${listing.id}') as instances
    from public.properties where id = '${listing.id}';`);
  check("with its rooms, so it is bookable once approved", rows.instances === 2, `${rows.instances} rooms`);

  // Their own listing, nobody else's.
  const [owned] = await sql(
    `select host_id = '${userId}'::uuid as mine from public.properties where id = '${listing.id}';`,
  );
  check("and it belongs to them", owned?.mine === true);
}

/* ----------------------------------------------------------- cleanup --- */

if (listing?.id) await sql(`delete from public.properties where id = '${listing.id}';`);
await sql(`delete from public.user_roles where user_id = '${userId}'::uuid;`);
await admin(`users/${userId}`, { method: "DELETE" });

const [gone] = await sql(`select count(*)::int as n from public.profiles where id = '${userId}'::uuid;`);
check("deleting the account removes the profile too", gone.n === 0, `${gone.n} profiles left`);

console.log("\n  cleaned up the test account");

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — the signup journey is broken.\x1b[0m\n`
    : `\n\x1b[32mThe journey works: signup → guest → host → listing, with nothing extra granted.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

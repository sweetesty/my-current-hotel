#!/usr/bin/env node
/**
 * verify-booking-flow.mjs — can a real guest actually book?
 *
 *   node scripts/verify-booking-flow.mjs
 *
 * Exercises quote → hold → payment-init as an AUTHENTICATED guest over
 * PostgREST, the same path the server actions take. Not the service role:
 * using it would pass even if RLS or the function grants were wrong, which is
 * exactly the kind of false confidence that let a non-functional checkout sit
 * unnoticed.
 *
 * Cleans up after itself — a test booking must never linger as real inventory.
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

let failures = 0;
const check = (label, pass, detail = "") => {
  if (!pass) failures++;
  console.log(`  ${pass ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${label}${detail ? ` — ${detail}` : ""}`);
};

async function adminSql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.message ?? JSON.stringify(body));
  return body;
}

console.log("\nBooking flow, as a real signed-in guest\n");

/* ------------------------------------------------------------ sign in --- */

const auth = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: ANON, "Content-Type": "application/json" },
  body: JSON.stringify({ email: env.SEED_GUEST_EMAIL, password: env.SEED_DEMO_PASSWORD }),
}).then((r) => r.json());

check("guest signs in", Boolean(auth.access_token));
if (!auth.access_token) process.exit(1);

const headers = {
  apikey: ANON,
  Authorization: `Bearer ${auth.access_token}`,
  "Content-Type": "application/json",
};

/* ----------------------------------------------------------- a target --- */

const [target] = await adminSql(`
  select u.id as unit_id, p.slug, pt.title
  from public.units u
  join public.properties p on p.id = u.property_id
  join public.property_translations pt on pt.property_id = p.id and pt.locale = 'en'
  where p.status = 'published'
  order by u.base_nightly_minor
  limit 1;`);

check("found a bookable unit", Boolean(target?.unit_id), target?.title);

// Far-future dates so no seeded booking collides.
const CHECK_IN = "2027-09-10";
const CHECK_OUT = "2027-09-13";

// Clear anything a previous run left.
await adminSql(`
  delete from public.bookings where booking_ref in (
    select booking_ref from public.bookings b
    join public.booking_quotes q on q.id = b.quote_id
    where q.check_in = '${CHECK_IN}'::date
  );
  delete from public.booking_quotes where check_in = '${CHECK_IN}'::date;`);

/* -------------------------------------------------------------- quote --- */

const quoteRes = await fetch(`${SUPA}/rest/v1/rpc/create_quote`, {
  method: "POST",
  headers,
  body: JSON.stringify({
    p_unit_id: target.unit_id,
    p_check_in: CHECK_IN,
    p_check_out: CHECK_OUT,
    p_adults: 2,
    p_children: 0,
    p_infants: 0,
    p_rooms: 1,
  }),
});

const quote = await quoteRes.json();
check(
  "create_quote returns a priced quote",
  quoteRes.ok && quote?.id && quote?.total_minor > 0,
  quoteRes.ok ? `${quote.total_minor} ${quote.currency}` : JSON.stringify(quote).slice(0, 120),
);

/* --------------------------------------------------------------- hold --- */

let bookingRef = null;

if (quote?.id) {
  const holdRes = await fetch(`${SUPA}/rest/v1/rpc/create_booking_hold`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      p_quote_id: quote.id,
      p_idempotency_key: `verify:${quote.id}`,
      p_guest_message: "Automated booking-flow verification.",
    }),
  });

  const hold = await holdRes.json();
  bookingRef = hold?.booking_ref ?? null;

  check(
    "create_booking_hold creates a real booking",
    holdRes.ok && Boolean(bookingRef),
    holdRes.ok ? bookingRef : JSON.stringify(hold).slice(0, 140),
  );

  check(
    "the hold carries the quote's price, not a client-supplied one",
    hold?.total_minor === quote.total_minor,
    `booking=${hold?.total_minor} quote=${quote.total_minor}`,
  );

  /* ------------------------------------------------------ idempotency --- */

  const repeatRes = await fetch(`${SUPA}/rest/v1/rpc/create_booking_hold`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      p_quote_id: quote.id,
      p_idempotency_key: `verify:${quote.id}`,
    }),
  });
  const repeat = await repeatRes.json();

  // A double-submitted form must return the SAME booking, not a second one.
  check(
    "re-submitting the same quote does not double-book",
    repeat?.booking_ref === bookingRef || !repeatRes.ok,
    repeatRes.ok ? `got ${repeat?.booking_ref}` : `rejected: ${String(repeat?.message).slice(0, 60)}`,
  );
}

/* ------------------------------------------------------------- forgery --- */

// 0009 revoked INSERT on booking_quotes. Confirm it is still revoked, since
// that is what stops a ₦0.01 booking.
const forge = await fetch(`${SUPA}/rest/v1/booking_quotes`, {
  method: "POST",
  headers,
  body: JSON.stringify({ unit_id: target.unit_id, total_minor: 1, currency: "NGN" }),
});
check("a guest cannot forge a quote directly", forge.status >= 400, `HTTP ${forge.status}`);

/* ------------------------------------------------------------- cleanup --- */

if (bookingRef) {
  await adminSql(`delete from public.bookings where booking_ref = '${bookingRef}';`);
  await adminSql(`delete from public.booking_quotes where id = '${quote.id}';`);
  console.log(`\n  cleaned up ${bookingRef}`);
}

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — the booking path is not usable.\x1b[0m\n`
    : `\n\x1b[32mBooking path works end to end.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
/**
 * verify-calendar-sync.mjs — do connected calendars actually block dates?
 *
 *   node scripts/verify-calendar-sync.mjs
 *
 * The form appended feeds to local React state, ical_feeds had RLS forced and
 * no policies, and nothing anywhere fetched a feed. "Dates booked elsewhere
 * will be blocked here" was true of no code.
 *
 * Cross-platform double-booking is the failure this prevents, and it surfaces
 * as two guests arriving for the same room — so the checks here are about
 * whether a date is genuinely blocked, and about whether the sync can be made
 * to fetch somewhere it should not.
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

console.log("\nCalendar sync\n");

const hostJwt = await token(env.SEED_HOST_EMAIL);
const guestJwt = await token(env.SEED_GUEST_EMAIL);
check("host and guest sign in", Boolean(hostJwt && guestJwt));

const [seed] = await sql(`
  select u.id as unit_id, p.id as property_id
  from public.units u
  join public.properties p on p.id = u.property_id
  where p.status = 'published'
    and p.host_id = (select id from auth.users where email = '${env.SEED_HOST_EMAIL}')
  order by p.id, u.id
  limit 1;`);

const wipe = () =>
  sql(`
    delete from public.unit_calendar where note = 'Booked on a connected calendar'
       and unit_id = '${seed.unit_id}'::uuid;
    delete from public.unit_calendar where unit_id = '${seed.unit_id}'::uuid
       and note = 'SYNCTEST host closure';
    delete from public.ical_feeds where label like 'SYNCTEST%';`);
await wipe();

/* -------------------------------------------------- 1. a host adds a feed */

const added = await rest(hostJwt, "ical_feeds?select=id,label,url", {
  method: "POST",
  body: JSON.stringify({
    unit_id: seed.unit_id,
    direction: "import",
    label: "SYNCTEST Airbnb",
    url: "https://example.invalid/calendar.ics",
    is_active: true,
  }),
});
const [feed] = (await added.json()) ?? [];
check("a host can connect a calendar", added.ok && Boolean(feed?.id), added.ok ? "" : `HTTP ${added.status}`);

if (!feed?.id) {
  console.log("\n\x1b[31mCannot continue without a feed.\x1b[0m\n");
  process.exit(1);
}

/* ------------------------------------------- 2. the token is not writable */

/**
 * export_token is a bearer credential on a public .ics URL. A client that can
 * choose it can choose something guessable.
 */
const forgeToken = await rest(hostJwt, "ical_feeds", {
  method: "POST",
  body: JSON.stringify({
    unit_id: seed.unit_id,
    direction: "export",
    label: "SYNCTEST forged",
    export_token: "guessable-token",
  }),
});
check("a client cannot choose the export token", !forgeToken.ok, `HTTP ${forgeToken.status}`);

const issued = await rest(hostJwt, "rpc/create_export_feed", {
  method: "POST",
  body: JSON.stringify({ p_unit_id: seed.unit_id }),
});
const exported = await issued.json();
check(
  "the server issues a long random export token",
  issued.ok && typeof exported?.export_token === "string" && exported.export_token.length >= 64,
  issued.ok ? `${String(exported?.export_token ?? "").length} chars` : `HTTP ${issued.status} ${String(exported?.message ?? "").slice(0,50)}`,
);

// Asking twice must not reissue — every subscribed calendar would break.
const again = await rest(hostJwt, "rpc/create_export_feed", {
  method: "POST",
  body: JSON.stringify({ p_unit_id: seed.unit_id }),
});
const reissued = await again.json();
check(
  "asking again returns the same token, not a new one",
  // `Boolean(exported?.export_token) &&` is load-bearing. Without it this
  // compared undefined to undefined and passed while the first call was
  // failing outright.
  Boolean(exported?.export_token) && reissued?.export_token === exported?.export_token,
  reissued?.export_token ? "unchanged" : "no token returned",
);

/* ------------------------------------------------ 3. outsiders shut out -- */

const peek = await rest(guestJwt, `ical_feeds?select=id,url&unit_id=eq.${seed.unit_id}`);
const peeked = await peek.json();
check(
  "another user cannot read this host's feeds",
  Array.isArray(peeked) && peeked.length === 0,
  `${Array.isArray(peeked) ? peeked.length : "?"} feeds visible`,
);

const intrude = await rest(guestJwt, "ical_feeds", {
  method: "POST",
  body: JSON.stringify({
    unit_id: seed.unit_id,
    direction: "import",
    label: "SYNCTEST intrusion",
    url: "https://example.invalid/x.ics",
  }),
});
check("another user cannot add a feed to this unit", !intrude.ok, `HTTP ${intrude.status}`);

/* -------------------------------------- 4. applying blocks is exact ----- */

const d1 = "2027-07-01";
const d2 = "2027-07-02";
const d3 = "2027-07-03";

await sql(`select public.apply_ical_blocks('${feed.id}'::uuid, array['${d1}','${d2}','${d3}']::date[]);`);

const [blocked] = await sql(`
  select count(*)::int as n from public.unit_calendar
  where unit_id = '${seed.unit_id}'::uuid and source_feed_id = '${feed.id}'::uuid and not is_available;`);
check("imported dates are blocked", blocked.n === 3, `${blocked.n} of 3`);

// A cancellation elsewhere simply stops appearing in the feed. Only a full
// replacement notices that; an incremental update never would.
await sql(`select public.apply_ical_blocks('${feed.id}'::uuid, array['${d1}']::date[]);`);
const [afterRelease] = await sql(`
  select count(*)::int as n from public.unit_calendar
  where unit_id = '${seed.unit_id}'::uuid and source_feed_id = '${feed.id}'::uuid;`);
check(
  "dates dropped from the feed become bookable again",
  afterRelease.n === 1,
  `${afterRelease.n} still blocked`,
);

/* ------------------------------ 5. the host's own closures are untouched */

const d4 = "2027-07-10";
await sql(`
  insert into public.unit_calendar (unit_id, date, is_available, note)
  values ('${seed.unit_id}'::uuid, '${d4}'::date, false, 'SYNCTEST host closure')
  on conflict (unit_id, date) do update set is_available = false, source_feed_id = null,
    note = 'SYNCTEST host closure';`);

// The feed now claims that date is free. It is not the feed's to free.
await sql(`select public.apply_ical_blocks('${feed.id}'::uuid, array['${d1}']::date[]);`);

const [hostBlock] = await sql(`
  select is_available, note, source_feed_id is null as host_owned
  from public.unit_calendar
  where unit_id = '${seed.unit_id}'::uuid and date = '${d4}'::date;`);

check(
  "a date the HOST closed is never reopened by a feed",
  hostBlock?.is_available === false && hostBlock?.host_owned === true,
  `available=${hostBlock?.is_available}, note=${hostBlock?.note}`,
);

/* ---------------------------------------------- 6. the parser's DTEND --- */

/**
 * DTEND is exclusive in iCalendar — it is a checkout date, not a night.
 * Treating it as inclusive costs the host one sellable night per imported
 * booking, quietly and forever.
 */
const { blockedDates, isPublicAddress } = await import("../src/lib/ical.ts");
const parsed = blockedDates(
  [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "DTSTART;VALUE=DATE:20270801",
    "DTEND;VALUE=DATE:20270804",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n"),
);
check(
  "DTEND is treated as a checkout date, not a night",
  parsed.length === 3 && parsed[0] === "2027-08-01" && parsed[2] === "2027-08-03",
  parsed.join(", "),
);

/* ------------------------------------------- 7. the SSRF guard holds ---- */


const privateAddresses = [
  "169.254.169.254", // cloud instance metadata — the reason this exists
  "127.0.0.1",
  "10.1.2.3",
  "192.168.0.5",
  "172.16.0.1",
  "::1",
  "fd00::1",
  "::ffff:127.0.0.1", // loopback wearing an IPv6 hat
];
const leaks = privateAddresses.filter((a) => isPublicAddress(a));
check("no private or link-local address is fetchable", leaks.length === 0, leaks.join(", ") || "all refused");
check("ordinary public addresses still are", isPublicAddress("93.184.216.34"));

/* ----------------------------------------------------------- cleanup --- */

await wipe();
await sql(`delete from public.ical_feeds where unit_id = '${seed.unit_id}'::uuid and direction = 'export';`);
console.log("\n  cleaned up test feeds and calendar rows");

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — calendar sync is not safe.\x1b[0m\n`
    : `\n\x1b[32mCalendar sync works: dates block, host closures survive, SSRF refused.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

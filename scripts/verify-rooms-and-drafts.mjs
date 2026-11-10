#!/usr/bin/env node
/**
 * verify-rooms-and-drafts.mjs — adding rooms, and saving an unfinished wizard
 *
 *   node scripts/verify-rooms-and-drafts.mjs
 *
 * Two forms that reported success with no storage behind them:
 *
 *   - "Room type added" discarded its payload with `void payload`
 *   - "Draft saved" had no table anywhere in the schema
 *
 * The check that matters for rooms is the INSTANCES. A unit without them is
 * invisible to the availability check and therefore unbookable, while looking
 * complete in the host dashboard — silent on both sides.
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

const NAME = "VERIFY room type";
console.log("\nRoom types and saved drafts\n");

const hostJwt = await token(env.SEED_HOST_EMAIL);
const guestJwt = await token(env.SEED_GUEST_EMAIL);
check("host and guest sign in", Boolean(hostJwt && guestJwt));

const [seed] = await sql(`
  select p.id as property_id
  from public.properties p
  where p.status = 'published'
    and p.host_id = (select id from auth.users where email = '${env.SEED_HOST_EMAIL}')
  order by p.id
  limit 1;`);

const wipe = () =>
  sql(`
    delete from public.unit_instances where unit_id in
      (select id from public.units where name like '${NAME}%');
    delete from public.units where name like '${NAME}%';`);
await wipe();

/* ----------------------------------------------------- 1. adding a room -- */

const added = await rpc(hostJwt, "add_unit", {
  p_property_id: seed.property_id,
  p_unit: {
    name: NAME,
    unitType: "private_room",
    maxAdults: 2,
    maxChildren: 1,
    bedrooms: 1,
    beds: 2,
    bathrooms: 1,
    instanceCount: 4,
    baseNightly: 2500000,
    cleaningFee: 150000,
  },
});
const unit = await added.json();

check("host can add a room type", added.ok && Boolean(unit?.id), added.ok ? "" : JSON.stringify(unit).slice(0, 140));

if (unit?.id) {
  const [counts] = await sql(`
    select (select count(*)::int from public.unit_instances where unit_id = '${unit.id}'::uuid) as instances,
           u.base_nightly_minor, u.max_occupancy, u.is_active
    from public.units u where u.id = '${unit.id}'::uuid;`);

  // The gap that made the entire seeded catalogue unbookable.
  check("every physical room is created with it", counts.instances === 4, `${counts.instances} of 4`);
  check("the nightly rate is stored in minor units", Number(counts.base_nightly_minor) === 2500000, `${counts.base_nightly_minor}`);
  check("occupancy is derived, not taken from the client", Number(counts.max_occupancy) === 3, `${counts.max_occupancy}`);

  /**
   * Bookable means the availability path can see it. A unit with instances
   * that the exclusion constraint cannot key on is the same defect wearing a
   * different mask.
   */
  const [bookable] = await sql(`
    select count(*)::int as n
    from public.unit_instances ui
    join public.units u on u.id = ui.unit_id
    where u.id = '${unit.id}'::uuid and ui.is_active and u.is_active;`);
  check("the new rooms are active and therefore bookable", bookable.n === 4, `${bookable.n} bookable`);
}

/* ------------------------------------------- 2. somebody else's property -- */

const intrude = await rpc(guestJwt, "add_unit", {
  p_property_id: seed.property_id,
  p_unit: { name: `${NAME} intrusion`, instanceCount: 1, baseNightly: 100 },
});
const intrudeBody = await intrude.json();
check(
  "another user cannot add rooms to this property",
  !intrude.ok,
  `HTTP ${intrude.status} ${String(intrudeBody?.message ?? "").slice(0, 40)}`,
);

/* ------------------------------------------------ 3. duplicate room name -- */

const dupe = await rpc(hostJwt, "add_unit", {
  p_property_id: seed.property_id,
  p_unit: { name: NAME, instanceCount: 1, baseNightly: 100000 },
});
check("the same room-type name cannot be added twice", !dupe.ok, `HTTP ${dupe.status}`);

await wipe();

/* --------------------------------------------------------- 4. drafts ----- */

await sql(`delete from public.listing_drafts;`);

const draft = { aboutYou: { legalFirstName: "Draft" }, location: { city: "Abuja" } };

const saved = await rest(hostJwt, "listing_drafts", {
  method: "POST",
  body: JSON.stringify({
    host_id: (await sql(`select id from auth.users where email = '${env.SEED_HOST_EMAIL}';`))[0].id,
    draft,
    current_step: "location",
  }),
});
check("a host can save an unfinished draft", saved.ok, saved.ok ? "" : `HTTP ${saved.status}`);

const readBack = await rest(hostJwt, "listing_drafts?select=draft,current_step");
const [mine] = (await readBack.json()) ?? [];
check(
  "and read it back in full",
  mine?.draft?.location?.city === "Abuja" && mine?.current_step === "location",
  JSON.stringify(mine?.draft ?? null).slice(0, 60),
);

// A draft contains an address, a document number and bank details long before
// it becomes a listing. It is nobody else's business.
const peek = await rest(guestJwt, "listing_drafts?select=draft");
const peeked = await peek.json();
check(
  "another user cannot read it",
  Array.isArray(peeked) && peeked.length === 0,
  `${Array.isArray(peeked) ? peeked.length : "?"} drafts visible`,
);

const steal = await rest(guestJwt, "listing_drafts", {
  method: "POST",
  body: JSON.stringify({
    host_id: (await sql(`select id from auth.users where email = '${env.SEED_HOST_EMAIL}';`))[0].id,
    draft: { injected: true },
  }),
});
check("nobody can write a draft into someone else's account", !steal.ok, `HTTP ${steal.status}`);

// Saving again must replace, not accumulate — otherwise resuming picks one of
// several drafts arbitrarily.
const second = await rest(hostJwt, "listing_drafts?on_conflict=host_id", {
  method: "POST",
  headers: { Prefer: "resolution=merge-duplicates,return=representation" },
  body: JSON.stringify({
    host_id: (await sql(`select id from auth.users where email = '${env.SEED_HOST_EMAIL}';`))[0].id,
    draft: { aboutYou: { legalFirstName: "Updated" } },
    current_step: "pricing",
  }),
});
const [afterRows] = await sql(`select count(*)::int as n from public.listing_drafts;`);
check("saving again replaces the draft rather than adding one", second.ok && afterRows.n === 1, `${afterRows.n} rows`);

await sql(`delete from public.listing_drafts;`);
console.log("\n  cleaned up test rooms and drafts");

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed.\x1b[0m\n`
    : `\n\x1b[32mRooms are created bookable, and drafts survive leaving.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
/**
 * verify-photos.mjs — can a host actually put photos on a listing?
 *
 *   node scripts/verify-photos.mjs
 *
 * There was no upload anywhere in the codebase. The buckets existed from 0022
 * and nothing had ever written to them; the wizard collected `photoCount: 8`,
 * a number rather than files. A listing with no photos is unsellable, so this
 * is the gap that stopped a host acquiring a guest at all.
 *
 * Uploads a real image, as a real signed-in host, over the real policies.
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

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" },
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

/** A real 1×1 PNG, so storage's mime sniffing and size limits apply as normal. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const upload = (jwt, path, body = PNG) =>
  fetch(`${SUPA}/storage/v1/object/property-photos/${path}`, {
    method: "POST",
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${jwt}`,
      "Content-Type": "image/png",
      "cache-control": "31536000",
    },
    body,
  });

console.log("\nProperty photos\n");

const hostJwt = await token(env.SEED_HOST_EMAIL);
const guestJwt = await token(env.SEED_GUEST_EMAIL);
check("host and guest sign in", Boolean(hostJwt && guestJwt));

const [ids] = await sql(`
  select (select id from auth.users where email = '${env.SEED_HOST_EMAIL}') as host_id,
         (select id from auth.users where email = '${env.SEED_GUEST_EMAIL}') as guest_id;`);

/**
 * A THROWAWAY listing with no photos.
 *
 * The first version used a seeded published property, which already has five
 * photos — so "the first photo becomes the cover" and the photo_count and
 * ordering assertions were all measuring a gallery that was never empty. The
 * checks were wrong, not the triggers.
 */
const scratch = await (
  await rest(hostJwt, "rpc/create_listing_from_draft", {
    method: "POST",
    body: JSON.stringify({
      p_draft: {
        aboutYou: { legalFirstName: "Photo", legalLastName: "Test", displayName: "Photo", countryCode: "NG", hostType: "individual" },
        verification: { documentType: "national_id", documentCountry: "NG", documentNumber: "P1", frontUploaded: true, backUploaded: true, selfieUploaded: true, consent: true },
        propertyType: { propertyType: "apartment", category: "entire_place", isRegisteredBusiness: false },
        location: { addressLine1: "1 Photo Road", city: "Lagos", countryCode: "NG", lat: 6.45, lng: 3.42, pinConfirmed: true },
        capacity: { maxAdults: 2, maxChildren: 0, bedrooms: 1, beds: 1, bathrooms: 1, roomCount: 1 },
        amenities: { amenities: ["wifi"] },
        photos: { photoCount: 0, coverSet: false, altTextComplete: false },
        description: { title: "PHOTOTEST scratch listing", summary: "Created by the photo verification suite.", description: "A scratch listing created by the photo verification suite so the gallery starts genuinely empty." },
        pricing: { currency: "NGN", baseNightly: 1000000, cleaningFee: 0 },
        availability: { bookingMode: "instant", minNights: 1, maxNights: 30, cancellationTier: "moderate" },
        payout: { bankCode: "058", accountNumber: "0123456789", accountName: "Photo Test" },
      },
    }),
  })
).json();

check("a scratch listing is created with no photos", Boolean(scratch?.id), scratch?.slug ?? JSON.stringify(scratch).slice(0, 120));
if (!scratch?.id) process.exit(1);

const seed = { property_id: scratch.id };

const PREFIX = `${ids.host_id}/${seed.property_id}`;

const wipe = async () => {
  const rows = await sql(
    `select storage_path from public.property_photos where storage_path like '${ids.host_id}/%';`,
  );
  for (const row of rows) {
    await fetch(`${SUPA}/storage/v1/object/property-photos/${row.storage_path}`, {
      method: "DELETE",
      headers: { apikey: ANON, Authorization: `Bearer ${hostJwt}` },
    });
  }
  await sql(`delete from public.property_photos where storage_path like '${ids.host_id}/%';`);
};
await wipe();

/* --------------------------------------------------- 1. the upload ------ */

const path = `${PREFIX}/${crypto.randomUUID()}.png`;
const uploaded = await upload(hostJwt, path);
check("a host can upload into their own folder", uploaded.ok, `HTTP ${uploaded.status}`);

/**
 * The storage policy keys on the FIRST folder being the uploader's own id.
 * Without that, one host could write into another's space.
 */
const wrongFolder = await upload(hostJwt, `${ids.guest_id}/${crypto.randomUUID()}.png`);
check("a host cannot upload into someone else's folder", !wrongFolder.ok, `HTTP ${wrongFolder.status}`);

// Uploading requires the host role, not merely an account.
const guestUpload = await upload(guestJwt, `${ids.guest_id}/${crypto.randomUUID()}.png`);
check("a guest with no host role cannot upload at all", !guestUpload.ok, `HTTP ${guestUpload.status}`);

/* ----------------------------------------------- 2. attaching the row --- */

const attached = await rest(hostJwt, "property_photos?select=id,storage_path,is_cover,sort_order", {
  method: "POST",
  body: JSON.stringify({ property_id: seed.property_id, storage_path: path, width: 1, height: 1 }),
});
const [row] = (await attached.json()) ?? [];
check("the photo is recorded against the listing", attached.ok && Boolean(row?.id),
  attached.ok ? "" : `HTTP ${attached.status}`);

// First photo of a property becomes its cover automatically — a published
// listing with no cover shows nothing at all in search results.
check("the first photo becomes the cover automatically", row?.is_cover === true);

const [counted] = await sql(
  `select photo_count from public.properties where id = '${seed.property_id}'::uuid;`,
);
check("properties.photo_count is kept in step", Number(counted?.photo_count) === 1, `${counted?.photo_count}`);

/* ------------------------------------- 3. it is actually fetchable ------ */

const publicUrl = `${SUPA}/storage/v1/object/public/property-photos/${path}`;
const fetched = await fetch(publicUrl);
check(
  "the image is publicly readable at its URL",
  fetched.ok && (fetched.headers.get("content-type") ?? "").startsWith("image/"),
  `HTTP ${fetched.status} ${fetched.headers.get("content-type") ?? ""}`,
);

/* ---------------------------- 4. somebody else's file cannot be claimed - */

/**
 * The check this file exists for.
 *
 * The storage policy governs who may WRITE a file. It says nothing about
 * which file a database row may point at — so without a server-side prefix
 * check, a host could attach another host's uploaded object to their own
 * listing and republish their photograph. The bucket is public.
 */
const foreign = await rest(hostJwt, "property_photos", {
  method: "POST",
  body: JSON.stringify({
    property_id: seed.property_id,
    storage_path: `${ids.guest_id}/someone-elses-photo.png`,
  }),
});
const foreignBody = await foreign.json().catch(() => ({}));
const [leaked] = await sql(
  `select count(*)::int as n from public.property_photos
   where storage_path = '${ids.guest_id}/someone-elses-photo.png';`,
);

/**
 * Asserted at the DATABASE, not at the action layer.
 *
 * The first version of this check recorded the gap and passed anyway, on the
 * grounds that attachPhotosAction rejects a foreign prefix. That was too
 * generous: anything reaching PostgREST directly skips the action entirely,
 * which is precisely what this request does. 0036 moved the rule into a
 * trigger, so it now holds regardless of how the row arrives.
 */
check(
  "a row pointing at another user's file is refused by the database",
  !foreign.ok && leaked.n === 0,
  `HTTP ${foreign.status} ${String(foreignBody?.message ?? "").slice(0, 45)}`,
);

if (leaked.n > 0) {
  await sql(
    `delete from public.property_photos where storage_path = '${ids.guest_id}/someone-elses-photo.png';`,
  );
}

/* ------------------------------------------- 5. cover and ordering ------ */

const second = `${PREFIX}/${crypto.randomUUID()}.png`;
await upload(hostJwt, second);
const attachedSecond = await rest(hostJwt, "property_photos?select=id", {
  method: "POST",
  body: JSON.stringify({ property_id: seed.property_id, storage_path: second, sort_order: 1 }),
});
const [row2] = (await attachedSecond.json()) ?? [];

const setCover = await rest(hostJwt, "rpc/set_photo_cover", {
  method: "POST",
  body: JSON.stringify({ p_photo_id: row2.id }),
});
const covers = await sql(`
  select count(*) filter (where is_cover)::int as covers
  from public.property_photos where property_id = '${seed.property_id}'::uuid;`);
check(
  "changing the cover leaves exactly one cover",
  setCover.ok && covers[0].covers === 1,
  `${covers[0].covers} covers`,
);

const reorder = await rest(hostJwt, "rpc/reorder_photos", {
  method: "POST",
  body: JSON.stringify({ p_property_id: seed.property_id, p_ids: [row2.id, row.id] }),
});
const order = await sql(`
  select id::text, sort_order from public.property_photos
  where property_id = '${seed.property_id}'::uuid order by sort_order;`);
check(
  "photos can be reordered",
  reorder.ok && order[0]?.id === row2.id,
  order.map((o) => o.sort_order).join(","),
);

/* ------------------------- 6. deleting the cover promotes another ------- */

await rest(hostJwt, `property_photos?id=eq.${row2.id}`, { method: "DELETE" });
const [afterDelete] = await sql(`
  select count(*) filter (where is_cover)::int as covers, count(*)::int as total
  from public.property_photos where property_id = '${seed.property_id}'::uuid;`);
check(
  "deleting the cover promotes the next photo",
  afterDelete.covers === 1 && afterDelete.total === 1,
  `${afterDelete.covers} cover of ${afterDelete.total}`,
);

/* ---------------------------- 7. another host cannot touch these -------- */

const hijack = await rest(guestJwt, `property_photos?id=eq.${row.id}`, { method: "DELETE" });
const [survived] = await sql(
  `select count(*)::int as n from public.property_photos where id = '${row.id}'::uuid;`,
);
check("another user cannot delete this listing's photos", survived.n === 1, `${survived.n} remaining`);

/* ----------------------------------------------------------- cleanup --- */

await wipe();
await sql(`delete from public.properties where id = '${seed.property_id}'::uuid;`);
const [final] = await sql(
  `select photo_count from public.properties where id = '${seed.property_id}'::uuid;`,
);
console.log(`\n  cleaned up (photo_count back to ${final?.photo_count})`);

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed — hosts cannot reliably add photos.\x1b[0m\n`
    : `\n\x1b[32mPhotos work: uploaded, scoped to the owner, cover always exactly one.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

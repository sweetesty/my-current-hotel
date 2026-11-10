/**
 * seed-db.ts — push the sample data into the real Supabase schema.
 *
 *   node --import ./scripts/ts-resolve.mjs scripts/seed-db.ts
 *
 * Reads the SAME modules the UI renders from, so the database and the fixtures
 * cannot drift. Once a route is switched over to Supabase it should show
 * exactly what it showed before — which is what makes the switch reviewable.
 *
 * Idempotent: every write is an upsert on a natural key, so re-running updates
 * rather than duplicating.
 *
 * REFUSES to run against a project whose URL is not in .env.local, and creates
 * auth users with a shared development password. Never point this at
 * production.
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { bookings } from "@/lib/data/bookings";
import { destinations } from "@/lib/data/destinations";
import { properties } from "@/lib/data/properties";
import { reviews } from "@/lib/data/reviews";
import { AMENITIES, CANCELLATION_POLICIES, PROPERTY_TYPES } from "@/lib/data/taxonomy";
import { users } from "@/lib/data/users";
import { CURRENCIES } from "@/lib/format";

/* ----------------------------------------------------------------- env --- */

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env: Record<string, string> = {};
for (const line of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
  if (m) env[m[1]!] = m[2]!;
}

const SUPA = env.NEXT_PUBLIC_SUPABASE_URL!;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY!;
const TOKEN = env.SUPABASE_ACCESS_TOKEN!;
const REF = SUPA.replace(/^https:\/\//, "").split(".")[0]!;
const PASSWORD = env.SEED_DEMO_PASSWORD!;

if (!SUPA || !SERVICE || !TOKEN) {
  console.error("Missing Supabase credentials in .env.local");
  process.exit(1);
}

/* --------------------------------------------------------------- helpers - */

async function sql(query: string) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error((body as { message?: string }).message ?? JSON.stringify(body));
  return body as Record<string, unknown>[];
}

/** Single-quote escaping for inline literals. */
const q = (v: string | null | undefined) => (v == null ? "NULL" : `'${v.replace(/'/g, "''")}'`);
const n = (v: number | null | undefined) => (v == null ? "NULL" : String(v));
const b = (v: boolean | null | undefined) => (v == null ? "NULL" : v ? "true" : "false");

const step = (label: string) => process.stdout.write(`  ${label.padEnd(34)}`);
const ok = (detail = "") => console.log(`\x1b[32mok\x1b[0m ${detail}`);

console.log(`\nSeeding ${REF}\n`);

/* ------------------------------------------------------- 1. reference ---- */

step("currencies");
await sql(`
  insert into public.currencies (code, symbol, minor_unit, display_name, is_active)
  values ${Object.entries(CURRENCIES)
    .map(([code, c]) => `(${q(code)}, ${q(c.symbol)}, ${n(c.minorUnit)}, ${q(c.name)}, true)`)
    .join(",\n         ")}
  on conflict (code) do update set
    symbol = excluded.symbol, display_name = excluded.display_name;`);
ok(`${Object.keys(CURRENCIES).length}`);

// Countries are derived from where supply and destinations actually are,
// rather than a hardcoded list that would drift from the fixtures.
const countryRows = new Map<string, { name: string; currency: string }>();
for (const p of properties) countryRows.set(p.countryCode, { name: p.country, currency: p.currency });
for (const d of destinations) {
  if (!countryRows.has(d.countryCode)) countryRows.set(d.countryCode, { name: d.country, currency: d.currency });
}

step("countries");
await sql(`
  insert into public.countries (code, name, default_currency, default_locale, guests_enabled, hosts_enabled, requires_registration_number)
  values ${[...countryRows.entries()]
    .map(([code, c]) => `(${q(code)}, ${q(c.name)}, ${q(c.currency)}, 'en', true, true, ${b(["PT", "FR", "ES", "NL", "JP"].includes(code))})`)
    .join(",\n         ")}
  on conflict (code) do update set name = excluded.name, default_currency = excluded.default_currency;`);
ok(`${countryRows.size}`);

step("regions (cities)");
const cities = new Map<string, string>();
for (const p of properties) cities.set(`${p.city}|${p.countryCode}`, p.city);
for (const d of destinations) cities.set(`${d.city}|${d.countryCode}`, d.city);
await sql(`
  insert into public.regions (country_code, level, name, slug)
  values ${[...cities.keys()]
    .map((key) => {
      const [city, code] = key.split("|");
      // `level` is a smallint depth, not a label. These cities have no parent
      // region, so they sit at depth 1.
      return `(${q(code)}, 1, ${q(city)}, ${q(`${city!.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${code!.toLowerCase()}`)})`;
    })
    .join(",\n         ")}
  on conflict (country_code, slug) do update set name = excluded.name;`);
ok(`${cities.size}`);

step("cancellation policies");
await sql(`
  insert into public.cancellation_policies (tier, name, summary, rules, is_system)
  values ${Object.entries(CANCELLATION_POLICIES)
    .map(([tier, p]) => {
      const policy = p as { label: string; summary: string; rules?: unknown };
      return `(${q(tier)}::cancellation_tier, ${q(policy.label)}, ${q(policy.summary)}, ${q(JSON.stringify(policy.rules ?? []))}::jsonb, true)`;
    })
    .join(",\n         ")}
  on conflict (tier) where is_system do update set
    name = excluded.name, summary = excluded.summary, rules = excluded.rules;`);
ok(`${Object.keys(CANCELLATION_POLICIES).length}`);

step("property types");
await sql(`
  insert into public.property_types (key, category, name, description, icon, sort_order, is_active)
  values ${PROPERTY_TYPES.map(
    (t, i) => `(${q(t.key)}, ${q(t.category)}, ${q(t.label)}, ${q(t.description)}, ${q(t.icon)}, ${n(i)}, true)`,
  ).join(",\n         ")}
  on conflict (key) do update set
    name = excluded.name, category = excluded.category, description = excluded.description;`);
ok(`${PROPERTY_TYPES.length}`);

step("amenities");
await sql(`
  insert into public.amenities (key, group_key, name, icon, is_filterable, is_highlight, sort_order, is_active)
  values ${AMENITIES.map(
    (a, i) =>
      `(${q(a.key)}, ${q(a.group)}, ${q(a.label)}, ${q(a.icon)}, ${b(a.isFilterable)}, ${b(a.isHighlight ?? false)}, ${n(i)}, true)`,
  ).join(",\n         ")}
  on conflict (key) do update set
    name = excluded.name, group_key = excluded.group_key, icon = excluded.icon;`);
ok(`${AMENITIES.length}`);

/* ------------------------------------------------------------ 2. users --- */

step("auth users");
const idMap = new Map<string, string>(); // sample id -> auth uuid

for (const u of users) {
  const lookup = await fetch(`${SUPA}/auth/v1/admin/users?filter=${encodeURIComponent(u.email)}`, {
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` },
  }).then((r) => r.json() as Promise<{ users?: { id: string; email: string }[] }>);

  let authUser = lookup.users?.find((x) => x.email === u.email);

  if (!authUser) {
    authUser = await fetch(`${SUPA}/auth/v1/admin/users`, {
      method: "POST",
      headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: u.email,
        password: PASSWORD,
        email_confirm: true,
        user_metadata: { display_name: u.displayName, given_name: u.givenName, family_name: u.familyName },
      }),
    }).then((r) => r.json() as Promise<{ id: string; email: string }>);
  }

  if (!authUser?.id) throw new Error(`Could not create auth user for ${u.email}`);
  idMap.set(u.id, authUser.id);
}
ok(`${idMap.size}`);

step("profiles");
await sql(`
  insert into public.profiles (id, display_name, given_name, family_name, bio, avatar_path,
                               country_code, city, preferred_currency, preferred_locale,
                               member_since, is_superhost, identity_status, account_status,
                               response_rate_pct, response_time_mins)
  values ${users
    .map(
      (u) =>
        `(${q(idMap.get(u.id))}::uuid, ${q(u.displayName)}, ${q(u.givenName)}, ${q(u.familyName)}, ${q(u.bio ?? null)}, ${q(u.avatarUrl)},
          ${q(u.countryCode)}, ${q(u.city ?? null)}, ${q(u.preferredCurrency)}, ${q(u.preferredLocale)},
          ${q(u.memberSince)}::date, ${b(u.isSuperhost ?? false)}, ${q(u.identityStatus)}::verification_status,
          ${q(u.accountStatus)}::account_status, ${n(u.responseRatePct ?? null)}, ${n(u.responseTimeMins ?? null)})`,
    )
    .join(",\n         ")}
  on conflict (id) do update set
    display_name = excluded.display_name, bio = excluded.bio, avatar_path = excluded.avatar_path,
    city = excluded.city, is_superhost = excluded.is_superhost,
    identity_status = excluded.identity_status, response_rate_pct = excluded.response_rate_pct,
    response_time_mins = excluded.response_time_mins;`);
ok(`${users.length}`);

step("host roles");
await sql(`
  insert into public.user_roles (user_id, role)
  select id, 'host'::user_role from public.profiles
  where id in (${users.filter((u) => u.roles.includes("host")).map((u) => `${q(idMap.get(u.id))}::uuid`).join(", ")})
  on conflict (user_id, role) do update set revoked_at = null;`);
ok(`${users.filter((u) => u.roles.includes("host")).length}`);

/* ------------------------------------------------------- 3. properties --- */

step("properties");
for (const p of properties) {
  const hostId = idMap.get(p.hostId);
  if (!hostId) {
    console.warn(`\n    skipped ${p.slug}: host ${p.hostId} has no auth user`);
    continue;
  }

  await sql(`
    insert into public.properties (
      host_id, property_type_id, slug, status, booking_mode, country_code,
      region_id, address_line1, city, neighbourhood, postal_code, currency, cancellation_policy_id,
      location, approx_location, registration_number,
      min_nightly_minor, max_occupancy, instance_count, photo_count,
      rating_avg, rating_count, submitted_at, published_at, created_at
    )
    select
      ${q(hostId)}::uuid,
      pt.id,
      ${q(p.slug)},
      ${q(p.status)}::property_status,
      ${q(p.bookingMode)}::booking_mode,
      ${q(p.countryCode)},
      r.id,
      ${q(p.addressLine1)},
      ${q(p.city)},
      ${q(p.neighbourhood ?? null)},
      ${q(p.postalCode ?? null)},
      ${q(p.currency)},
      cp.id,
      st_setsrid(st_makepoint(${n(p.lng)}, ${n(p.lat)}), 4326)::geography,
      -- Approximate location: the exact point jittered, which is what the
      -- public map renders. The real point never leaves the server.
      st_setsrid(st_makepoint(${n(p.lng)} + 0.004, ${n(p.lat)} - 0.003), 4326)::geography,
      ${q(p.registrationNumber ?? null)},
      ${n(Math.min(...p.units.map((u) => u.baseNightlyMinor)))},
      ${n(p.units.reduce((a, u) => a + u.maxOccupancy, 0))},
      ${n(p.units.reduce((a, u) => a + u.instanceCount, 0))},
      ${n(p.photos.length)},
      ${n(p.ratingAvg)},
      ${n(p.ratingCount)},
      ${q(p.submittedAt ?? null)}::timestamptz,
      ${q(p.publishedAt ?? null)}::timestamptz,
      ${q(p.createdAt ?? null)}::timestamptz
    from public.property_types pt
    cross join public.cancellation_policies cp
    left join public.regions r on r.name = ${q(p.city)} and r.country_code = ${q(p.countryCode)}
    where pt.key = ${q(p.propertyType)}
      and cp.tier = ${q(p.cancellationTier)}::cancellation_tier and cp.is_system
    on conflict (slug) do update set
      status = excluded.status, rating_avg = excluded.rating_avg,
      rating_count = excluded.rating_count, min_nightly_minor = excluded.min_nightly_minor,
      published_at = excluded.published_at,
      neighbourhood = excluded.neighbourhood;`);
}
ok(`${properties.length}`);

step("property translations");
await sql(`
  insert into public.property_translations (property_id, locale, title, summary, description, neighbourhood_description, getting_around)
  values ${properties
    .map(
      (p) =>
        `((select id from public.properties where slug = ${q(p.slug)}), 'en', ${q(p.title)}, ${q(p.summary)}, ${q(p.description)}, ${q(p.neighbourhoodDescription ?? null)}, ${q(p.gettingAround ?? null)})`,
    )
    .join(",\n         ")}
  on conflict (property_id, locale) do update set
    title = excluded.title, summary = excluded.summary, description = excluded.description,
    neighbourhood_description = excluded.neighbourhood_description,
    getting_around = excluded.getting_around;`);
ok(`${properties.length}`);

step("units");
for (const p of properties) {
  for (const [i, u] of p.units.entries()) {
    await sql(`
      insert into public.units (
        property_id, name, unit_type, max_adults, max_children, max_occupancy,
        bedrooms, beds, bathrooms, size_sqm, base_nightly_minor, weekend_nightly_minor,
        cleaning_fee_minor, security_deposit_minor, extra_guest_fee_minor, extra_guest_after,
        is_active, sort_order
      )
      select pr.id, ${q(u.name)}, ${q(u.unitType)},
             ${n(u.maxAdults)}, ${n(u.maxChildren)}, ${n(u.maxOccupancy)},
             ${n(u.bedrooms)}, ${n(u.beds)}, ${n(u.bathrooms)}, ${n(u.sizeSqm ?? null)},
             ${n(u.baseNightlyMinor)}, ${n(u.weekendNightlyMinor ?? null)},
             -- These columns are NOT NULL *with a default*, so an explicit
             -- NULL overrides the default and fails. "No deposit" and "no
             -- extra guest fee" are genuinely zero, not unknown.
             ${n(u.cleaningFeeMinor ?? 0)}, ${n(u.securityDepositMinor ?? 0)},
             ${n(u.extraGuestFeeMinor ?? 0)}, ${n(u.extraGuestAfter ?? null)},
             ${b(u.isActive)}, ${n(i)}
      from public.properties pr where pr.slug = ${q(p.slug)}
      on conflict (property_id, name) do update set
        base_nightly_minor = excluded.base_nightly_minor,
        max_occupancy = excluded.max_occupancy,
        cleaning_fee_minor = excluded.cleaning_fee_minor;`);
  }
}
ok(`${properties.reduce((a, p) => a + p.units.length, 0)}`);

/* ------------------------------------------------- 3b. unit instances --- */

/**
 * The physical rooms.
 *
 * A unit is a KIND of room; an instance is one of the actual rooms of that
 * kind. The anti-double-booking exclusion constraint keys on instance_id, and
 * create_booking_hold() allocates one with FOR UPDATE SKIP LOCKED.
 *
 * Without these rows every booking attempt fails with `dates_unavailable` —
 * which is exactly what happened: the seed created units and stopped, so the
 * whole catalogue looked bookable and nothing could actually be booked.
 */
step("unit instances");
let instanceCount = 0;
for (const p of properties) {
  for (const u of p.units) {
    await sql(`
      insert into public.unit_instances (unit_id, label)
      select un.id, 'Room ' || g
      from public.units un
      join public.properties pr on pr.id = un.property_id
      cross join generate_series(1, ${n(u.instanceCount)}) as g
      where pr.slug = ${q(p.slug)} and un.name = ${q(u.name)}
      on conflict (unit_id, label) do nothing;`);
    instanceCount += u.instanceCount;
  }
}
ok(`${instanceCount}`);

/* ----------------------------------------------------- 4. photos/links --- */

step("property photos");
let photoCount = 0;
for (const p of properties) {
  const values = p.photos
    .map(
      (ph, i) =>
        // alt_text is jsonb, keyed by locale — alt text has to be translated
        // like any other user-facing string.
        `((select id from public.properties where slug = ${q(p.slug)}), ${q(ph.url)}, ${q(JSON.stringify({ en: ph.alt }))}::jsonb, ${n(i)}, ${b(i === 0)}, 'approved')`,
    )
    .join(",\n         ");
  if (!values) continue;

  await sql(`
    insert into public.property_photos (property_id, storage_path, alt_text, sort_order, is_cover, moderation_status)
    values ${values}
    on conflict (property_id, storage_path) do update set
      alt_text = excluded.alt_text, sort_order = excluded.sort_order, is_cover = excluded.is_cover;`);
  photoCount += p.photos.length;
}
ok(`${photoCount}`);

step("property amenities");
let amenityLinks = 0;
for (const p of properties) {
  if (!p.amenityKeys.length) continue;
  await sql(`
    insert into public.property_amenities (property_id, amenity_id)
    select pr.id, a.id
    from public.properties pr
    cross join public.amenities a
    where pr.slug = ${q(p.slug)}
      and a.key in (${p.amenityKeys.map((k) => q(k)).join(", ")})
    on conflict (property_id, amenity_id) do nothing;`);
  amenityLinks += p.amenityKeys.length;
}
ok(`${amenityLinks}`);

/* --------------------------------------------------------- 5. bookings --- */

step("bookings");
let bookingCount = 0;
for (const bk of bookings) {
  const guestId = idMap.get(bk.guestId);
  const hostId = idMap.get(bk.hostId);
  const property = properties.find((p) => p.id === bk.propertyId);
  const unit = property?.units.find((u) => u.id === bk.unitId);

  // Skip rather than guess. A booking whose property or parties are missing
  // would be a row nothing can render.
  if (!guestId || !hostId || !property || !unit) continue;

  // `nights` is omitted deliberately: it is a GENERATED column derived from
  // check_out - check_in, and inserting into one is rejected outright.
  await sql(`
    insert into public.bookings (
      booking_ref, property_id, unit_id, guest_id, host_id,
      status, payment_status, stay_range, check_in, check_out,
      adults, children, infants, rooms,
      listing_currency, charge_currency, price_breakdown,
      total_minor, host_payout_minor, platform_revenue_minor,
      cancellation_policy_snapshot, guest_message, special_requests,
      confirmed_at, cancelled_at, cancelled_by, cancellation_reason, created_at
    )
    select
      ${q(bk.ref)}, pr.id, un.id, ${q(guestId)}::uuid, ${q(hostId)}::uuid,
      ${q(bk.status)}::booking_status, ${q(bk.paymentStatus)}::payment_status,
      daterange(${q(bk.checkIn)}::date, ${q(bk.checkOut)}::date, '[)'),
      ${q(bk.checkIn)}::date, ${q(bk.checkOut)}::date,
      ${n(bk.adults)}, ${n(bk.children)}, ${n(bk.infants)}, ${n(bk.rooms)},
      ${q(bk.currency)}, ${q(bk.currency)},
      ${q(JSON.stringify(bk.breakdown))}::jsonb,
      ${n(bk.totalMinor)}, ${n(bk.hostPayoutMinor)}, ${n(bk.platformRevenueMinor)},
      ${q(JSON.stringify({ tier: bk.cancellationTier }))}::jsonb,
      ${q(bk.guestMessage ?? null)}, ${q(bk.specialRequests ?? null)},
      ${q(bk.confirmedAt ?? null)}::timestamptz, ${q(bk.cancelledAt ?? null)}::timestamptz,
      -- cancelled_by stores WHO cancelled, as a uuid, not which side. The
      -- fixtures record the side, so it is resolved to that party's id here.
      ${q(
        bk.cancelledBy === "guest"
          ? guestId
          : bk.cancelledBy === "host"
            ? hostId
            : null,
      )}::uuid,
      ${q(bk.cancellationReason ?? null)},
      ${q(bk.createdAt ?? null)}::timestamptz
    from public.properties pr
    join public.units un on un.property_id = pr.id and un.name = ${q(unit.name)}
    where pr.slug = ${q(property.slug)}
    on conflict (booking_ref) do update set
      status = excluded.status, payment_status = excluded.payment_status,
      total_minor = excluded.total_minor;`);
  bookingCount += 1;
}
ok(`${bookingCount}`);

/* ---------------------------------------------------------- 6. reviews --- */

step("reviews");

/**
 * The eligibility trigger refuses a review outside the 14-day window after
 * check-out, which is correct and must stay that way — it is what stops
 * someone reviewing a stay from last year.
 *
 * The seed is backfilling history, so every one of these is legitimately
 * outside the window. Suspending the trigger is honest about that; weakening
 * the trigger to let the seed through would disable the rule for real users
 * too.
 *
 * Re-enabled in a finally block below, so an error mid-seed cannot leave the
 * database with the rule switched off.
 */
await sql(`alter table public.reviews disable trigger reviews_eligibility;`);

let reviewCount = 0;
try {
for (const r of reviews) {
  const authorId = idMap.get(r.authorId);
  const subjectId = idMap.get(r.subjectId);
  if (!authorId || !subjectId) continue;

  const ratings = r.ratings ?? {};

  await sql(`
    insert into public.reviews (
      booking_id, property_id, author_id, subject_id, review_type, status,
      rating_overall, rating_cleanliness, rating_accuracy, rating_checkin,
      rating_communication, rating_location, rating_value,
      body, submitted_at, published_at
    )
    select
      bk.id, bk.property_id, ${q(authorId)}::uuid, ${q(subjectId)}::uuid,
      ${q(r.type)}::review_type, ${q(r.status)}::review_status,
      ${n(r.ratingOverall)}, ${n(ratings.cleanliness ?? null)}, ${n(ratings.accuracy ?? null)},
      ${n(ratings.checkIn ?? null)}, ${n(ratings.communication ?? null)},
      ${n(ratings.location ?? null)}, ${n(ratings.value ?? null)},
      ${q(r.body)}, ${q(r.submittedAt)}::timestamptz, ${q(r.publishedAt ?? null)}::timestamptz
    from public.bookings bk
    where bk.booking_ref = ${q(bookings.find((b) => b.id === r.bookingId)?.ref ?? "")}
    on conflict do nothing;`);
    reviewCount += 1;
  }
} finally {
  await sql(`alter table public.reviews enable trigger reviews_eligibility;`);
}
ok(`${reviewCount}`);

console.log("\n\x1b[32mSeed complete.\x1b[0m\n");

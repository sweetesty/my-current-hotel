/**
 * verify-queries.ts — does the Supabase layer return what the fixtures do?
 *
 *   node --import ./scripts/ts-resolve.mjs scripts/verify-queries.ts
 *
 * The whole migration strategy rests on the query layer returning the same
 * `Property` shape as src/lib/data. This checks that field by field against
 * the real database, so a route can be switched over knowing the page will
 * render identically — and so any difference is caught here rather than
 * spotted by eye on a screenshot three steps later.
 *
 * Queries run through PostgREST with the ANON key, exactly as a signed-out
 * visitor would, rather than through the service role. Using the service role
 * here would pass even if RLS blocked every public read.
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { properties as fixtures } from "@/lib/data/properties";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env: Record<string, string> = {};
for (const line of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
  if (m) env[m[1]!] = m[2]!;
}

const SUPA = env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

const SELECT = [
  "id,slug,host_id,status,booking_mode,country_code,city,currency",
  "rating_avg,rating_count,min_nightly_minor,max_occupancy",
  "property_types(key,category)",
  "cancellation_policies(tier)",
  "property_translations(locale,title,summary)",
  "property_photos(id,storage_path,sort_order,is_cover)",
  "property_amenities(amenities(key))",
  "units(id,name,base_nightly_minor,max_occupancy)",
].join(",");

const res = await fetch(
  `${SUPA}/rest/v1/properties?select=${encodeURIComponent(SELECT)}&status=eq.published`,
  { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } },
);

if (!res.ok) {
  console.error(`\x1b[31mQuery failed: HTTP ${res.status}\x1b[0m`, await res.text());
  process.exit(1);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const rows: any[] = await res.json();

const published = fixtures.filter((p) => p.status === "published");
let failures = 0;

const check = (label: string, pass: boolean, detail = "") => {
  if (!pass) failures++;
  console.log(`  ${pass ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${label}${detail ? ` — ${detail}` : ""}`);
};

console.log(`\nComparing Supabase against the fixtures\n`);

check(
  "published listing count",
  rows.length === published.length,
  `db=${rows.length} fixtures=${published.length}`,
);

/**
 * The exact and approximate geography columns must be unreachable with the
 * anon key. This is the control that stops a listing page leaking a host's
 * address, so it is asserted rather than assumed.
 */
const leak = await fetch(`${SUPA}/rest/v1/properties?select=location,approx_location&limit=1`, {
  headers: { apikey: ANON, Authorization: `Bearer ${ANON}` },
});
check(
  "raw coordinates are NOT readable by anon",
  leak.status >= 400,
  `HTTP ${leak.status}`,
);

for (const fixture of published) {
  const row = rows.find((r) => r.slug === fixture.slug);
  if (!row) {
    check(fixture.slug, false, "missing from the database");
    continue;
  }

  const text = (row.property_translations ?? []).find((t: any) => t.locale === "en") ?? {};
  const amenityKeys: string[] = (row.property_amenities ?? [])
    .map((pa: any) => pa.amenities?.key)
    .filter(Boolean);

  const mismatches: string[] = [];
  const cmp = (field: string, db: unknown, fx: unknown) => {
    if (db !== fx) mismatches.push(`${field}: db=${JSON.stringify(db)} fixture=${JSON.stringify(fx)}`);
  };

  cmp("title", text.title, fixture.title);
  cmp("summary", text.summary, fixture.summary);
  cmp("propertyType", row.property_types?.key, fixture.propertyType);
  cmp("category", row.property_types?.category, fixture.category);
  cmp("cancellationTier", row.cancellation_policies?.tier, fixture.cancellationTier);
  cmp("currency", row.currency, fixture.currency);
  cmp("city", row.city, fixture.city);
  cmp("bookingMode", row.booking_mode, fixture.bookingMode);
  cmp("ratingCount", row.rating_count, fixture.ratingCount);
  cmp("units", (row.units ?? []).length, fixture.units.length);
  cmp("photos", (row.property_photos ?? []).length, fixture.photos.length);
  cmp("amenities", amenityKeys.length, fixture.amenityKeys.length);
  cmp(
    "minNightlyMinor",
    row.min_nightly_minor,
    Math.min(...fixture.units.map((u) => u.baseNightlyMinor)),
  );

  check(fixture.slug.slice(0, 44).padEnd(44), mismatches.length === 0, mismatches.join("; "));
}

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed.\x1b[0m\n`
    : `\n\x1b[32mSupabase matches the fixtures.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

// @ts-check
/**
 * Seeds the three demo accounts and a minimal working catalogue.
 *
 *   npm run seed
 *
 * Reads credentials from .env.local. No password is hard-coded here and none
 * should ever be committed. Refuses to run against anything that looks like
 * production — accidentally seeding live auth tables is unrecoverable.
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/* ------------------------------------------------------------------ env */

function loadEnv() {
  const file = join(root, ".env.local");
  if (!existsSync(file)) {
    fail(".env.local not found. Copy .env.example and fill it in first.");
  }
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    const [, key, raw] = match;
    if (process.env[key] === undefined) {
      process.env[key] = raw.replace(/^["']|["']$/g, "");
    }
  }
}

function fail(message) {
  console.error(`\n  ✗ ${message}\n`);
  process.exit(1);
}

loadEnv();

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PASSWORD = process.env.SEED_DEMO_PASSWORD;

if (!URL || !SERVICE_KEY) fail("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
if (!PASSWORD || PASSWORD === "change-me-locally-only") {
  fail("Set SEED_DEMO_PASSWORD in .env.local to something of your own first.");
}
if (PASSWORD.length < 12) fail("SEED_DEMO_PASSWORD must be at least 12 characters.");

/**
 * Production guard. The service role key bypasses RLS entirely, so a seed run
 * against the wrong project rewrites real users' accounts.
 */
const isLocal = URL.includes("localhost") || URL.includes("127.0.0.1");
const allowRemote = process.argv.includes("--i-understand-this-is-not-local");

if (!isLocal && !allowRemote) {
  fail(
    `Refusing to seed a non-local project.\n` +
    `    URL: ${URL}\n` +
    `    If this really is a staging project, re-run with --i-understand-this-is-not-local`,
  );
}

const db = createClient(URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

/* ---------------------------------------------------------------- users */

const ACCOUNTS = [
  {
    email: process.env.SEED_GUEST_EMAIL ?? "guest@demo.mycurrenthotel.com",
    roles: ["guest"],
    profile: {
      display_name: "Adaeze Okonkwo",
      given_name: "Adaeze",
      family_name: "Okonkwo",
      country_code: "NG",
      preferred_currency: "NGN",
      timezone: "Africa/Lagos",
      identity_status: "verified",
      bio: "Product manager in Lagos. Travels most months, usually for work.",
    },
  },
  {
    email: process.env.SEED_HOST_EMAIL ?? "host@demo.mycurrenthotel.com",
    roles: ["guest", "host"],
    profile: {
      display_name: "Tunde Bakare",
      given_name: "Tunde",
      family_name: "Bakare",
      country_code: "NG",
      preferred_currency: "NGN",
      timezone: "Africa/Lagos",
      identity_status: "verified",
      is_superhost: true,
      response_rate_pct: 99,
      response_time_mins: 24,
      bio: "I look after four places across Lagos and one cabin on the Jos plateau.",
    },
  },
  {
    email: process.env.SEED_ADMIN_EMAIL ?? "admin@demo.mycurrenthotel.com",
    // Note: admin_super is granted here by the SERVICE ROLE, which is the only
    // way it can ever happen. No user-facing path grants an admin role.
    roles: ["guest", "admin_super"],
    profile: {
      display_name: "Emeka Nwosu",
      given_name: "Emeka",
      family_name: "Nwosu",
      country_code: "NG",
      preferred_currency: "NGN",
      timezone: "Africa/Lagos",
      identity_status: "verified",
      bio: "Platform operations.",
    },
  },
];

async function upsertUser(account) {
  // Look for an existing account first so re-running the seed is idempotent.
  const { data: list, error: listErr } = await db.auth.admin.listUsers({ perPage: 1000 });
  if (listErr) throw listErr;

  const existing = list.users.find((u) => u.email === account.email);

  let userId;
  if (existing) {
    userId = existing.id;
    const { error } = await db.auth.admin.updateUserById(userId, {
      password: PASSWORD,
      email_confirm: true,
    });
    if (error) throw error;
    console.log(`  ↻ ${account.email}`);
  } else {
    const { data, error } = await db.auth.admin.createUser({
      email: account.email,
      password: PASSWORD,
      email_confirm: true,            // skip the verification email locally
      user_metadata: {
        display_name: account.profile.display_name,
        given_name: account.profile.given_name,
        family_name: account.profile.family_name,
      },
    });
    if (error) throw error;
    userId = data.user.id;
    console.log(`  + ${account.email}`);
  }

  // The signup trigger already created a profile row; fill in the rest.
  const { error: profileErr } = await db
    .from("profiles")
    .update({ ...account.profile, email_verified_at: new Date().toISOString() })
    .eq("id", userId);
  if (profileErr) throw profileErr;

  for (const role of account.roles) {
    const { error } = await db
      .from("user_roles")
      .upsert({ user_id: userId, role, revoked_at: null }, { onConflict: "user_id,role" });
    if (error) throw error;
  }

  return userId;
}

/* ------------------------------------------------------------ reference */

const COUNTRIES = [
  { code: "NG", name: "Nigeria", default_currency: "NGN", guests_enabled: true, hosts_enabled: true, phone_prefix: "+234" },
  { code: "GH", name: "Ghana", default_currency: "GHS", guests_enabled: true, hosts_enabled: true, phone_prefix: "+233" },
  { code: "KE", name: "Kenya", default_currency: "KES", guests_enabled: true, hosts_enabled: true, phone_prefix: "+254" },
  { code: "ZA", name: "South Africa", default_currency: "ZAR", guests_enabled: true, hosts_enabled: true, phone_prefix: "+27" },
  { code: "TZ", name: "Tanzania", default_currency: "USD", guests_enabled: true, hosts_enabled: true, phone_prefix: "+255" },
  { code: "MA", name: "Morocco", default_currency: "EUR", guests_enabled: true, hosts_enabled: true, phone_prefix: "+212" },
  { code: "PT", name: "Portugal", default_currency: "EUR", guests_enabled: true, hosts_enabled: false, requires_registration_number: true, registration_number_label: "Alojamento Local number", phone_prefix: "+351" },
];

const CURRENCIES = [
  { code: "NGN", symbol: "₦", minor_unit: 2, display_name: "Nigerian Naira" },
  { code: "USD", symbol: "$", minor_unit: 2, display_name: "US Dollar" },
  { code: "EUR", symbol: "€", minor_unit: 2, display_name: "Euro" },
  { code: "GBP", symbol: "£", minor_unit: 2, display_name: "British Pound" },
  { code: "ZAR", symbol: "R", minor_unit: 2, display_name: "South African Rand" },
  { code: "KES", symbol: "KSh", minor_unit: 2, display_name: "Kenyan Shilling" },
  { code: "GHS", symbol: "₵", minor_unit: 2, display_name: "Ghanaian Cedi" },
];

const PROPERTY_TYPES = [
  { key: "apartment", category: "entire_place", name: "Apartment", sort_order: 1 },
  { key: "villa", category: "entire_place", name: "Villa", sort_order: 2 },
  { key: "serviced_apartment", category: "entire_place", name: "Serviced apartment", sort_order: 3 },
  { key: "hotel_room", category: "hotel", name: "Hotel room", sort_order: 4 },
  { key: "boutique_hotel", category: "hotel", name: "Boutique hotel", sort_order: 5 },
  { key: "resort", category: "hotel", name: "Resort", sort_order: 6 },
  { key: "guesthouse", category: "private_room", name: "Guesthouse", sort_order: 7 },
  { key: "cabin", category: "entire_place", name: "Cabin & lodge", sort_order: 8 },
  { key: "hostel_bed", category: "shared_room", name: "Hostel bed", sort_order: 9 },
  { key: "unique_stay", category: "entire_place", name: "Unique stay", sort_order: 10 },
];

const AMENITIES = [
  ["wifi", "popular", "Fast Wi-Fi", "Wifi", true],
  ["air_conditioning", "popular", "Air conditioning", "Wind", true],
  ["pool", "popular", "Swimming pool", "Waves", true],
  ["kitchen", "popular", "Kitchen", "CookingPot", true],
  ["free_parking", "popular", "Free parking", "CircleParking", true],
  ["workspace", "popular", "Dedicated workspace", "Laptop", true],
  ["generator", "popular", "Backup power / generator", "Zap", true],
  ["gym", "popular", "Gym", "Dumbbell", false],
  ["breakfast", "popular", "Breakfast included", "Croissant", false],
  ["pet_friendly", "popular", "Pets allowed", "PawPrint", false],
  ["washer", "bedroom", "Washing machine", "WashingMachine", false],
  ["tv", "entertainment", "Smart TV", "Tv", false],
  ["balcony", "outdoor", "Balcony", "Building2", false],
  ["garden", "outdoor", "Garden", "Trees", false],
  ["beach_access", "outdoor", "Beach access", "Umbrella", false],
  ["sea_view", "outdoor", "Sea view", "Waves", false],
  ["terrace", "outdoor", "Rooftop terrace", "Sun", false],
  ["secure_parking", "parking", "Secure parking", "ShieldCheck", false],
  ["airport_shuttle", "parking", "Airport shuttle", "PlaneTakeoff", false],
  ["self_checkin", "services", "Self check-in", "KeyRound", false],
  ["24h_reception", "services", "24-hour reception", "Clock", false],
  ["daily_housekeeping", "services", "Daily housekeeping", "Sparkles", false],
  ["security_24h", "safety", "24-hour security", "ShieldCheck", false],
  ["smoke_alarm", "safety", "Smoke alarm", "AlarmSmoke", false],
  ["step_free", "accessibility", "Step-free access", "Accessibility", false],
  ["lift", "accessibility", "Lift", "ArrowUpDown", false],
].map(([key, group_key, name, icon, is_highlight], i) => ({
  key, group_key, name, icon, is_highlight, sort_order: i,
}));

const POLICIES = [
  {
    tier: "flexible", name: "Flexible",
    summary: "Full refund up to 24 hours before check-in.",
    rules: [{ cutoff_hours_before: 24, refund_pct: 100 }, { cutoff_hours_before: 0, refund_pct: 0 }],
  },
  {
    tier: "moderate", name: "Moderate",
    summary: "Full refund up to 5 days before check-in, then 50% up to 24 hours before.",
    rules: [
      { cutoff_hours_before: 120, refund_pct: 100 },
      { cutoff_hours_before: 24, refund_pct: 50 },
      { cutoff_hours_before: 0, refund_pct: 0 },
    ],
  },
  {
    tier: "firm", name: "Firm",
    summary: "Full refund up to 14 days before check-in, then 50% up to 7 days before.",
    rules: [
      { cutoff_hours_before: 336, refund_pct: 100 },
      { cutoff_hours_before: 168, refund_pct: 50 },
      { cutoff_hours_before: 0, refund_pct: 0 },
    ],
  },
  {
    tier: "strict", name: "Strict",
    summary: "50% refund up to 7 days before check-in. No refund after that.",
    rules: [{ cutoff_hours_before: 168, refund_pct: 50 }, { cutoff_hours_before: 0, refund_pct: 0 }],
  },
  {
    tier: "non_refundable", name: "Non-refundable",
    summary: "This rate cannot be refunded or changed after booking.",
    rules: [{ cutoff_hours_before: 0, refund_pct: 0 }],
  },
];

const FEE_RULES = [{
  scope: "global",
  scope_ref: null,
  host_commission_bps: Number(process.env.PLATFORM_HOST_COMMISSION_BPS ?? 1200),
  guest_service_fee_bps: Number(process.env.PLATFORM_GUEST_SERVICE_FEE_BPS ?? 700),
}];

const TAXES = [
  { country_code: "NG", tax_type: "vat", name: "VAT (7.5%)", calculation: "percent_of_accommodation", value_bps: 750 },
  { country_code: "NG", tax_type: "consumption", name: "State consumption tax (5%)", calculation: "percent_of_accommodation", value_bps: 500 },
  { country_code: "ZA", tax_type: "vat", name: "VAT (15%)", calculation: "percent_of_accommodation", value_bps: 1500 },
  { country_code: "GH", tax_type: "vat", name: "VAT & levies (15%)", calculation: "percent_of_accommodation", value_bps: 1500 },
  { country_code: "KE", tax_type: "vat", name: "VAT (16%)", calculation: "percent_of_accommodation", value_bps: 1600 },
  { country_code: "TZ", tax_type: "vat", name: "VAT (18%)", calculation: "percent_of_accommodation", value_bps: 1800 },
  { country_code: "MA", tax_type: "tourist", name: "Tourist tax", calculation: "per_person_per_night", amount_minor: 300, currency: "EUR" },
];

async function upsert(table, rows, conflict) {
  const { error } = await db.from(table).upsert(rows, { onConflict: conflict });
  if (error) throw new Error(`${table}: ${error.message}`);
  console.log(`  · ${table} (${rows.length})`);
}

/* ------------------------------------------------------------------ run */

async function main() {
  console.log(`\nSeeding ${URL}\n`);

  console.log("Reference data");
  await upsert("currencies", CURRENCIES, "code");
  await upsert("countries", COUNTRIES, "code");
  await upsert("property_types", PROPERTY_TYPES, "key");
  await upsert("amenities", AMENITIES, "key");
  await upsert("cancellation_policies", POLICIES, "tier");
  await upsert("taxes", TAXES, "id");
  await upsert("fee_rules", FEE_RULES, "id");

  console.log("\nDemo accounts");
  const ids = {};
  for (const account of ACCOUNTS) {
    ids[account.roles.includes("admin_super") ? "admin" : account.roles.includes("host") ? "host" : "guest"] =
      await upsertUser(account);
  }

  console.log(`
Done.

  Guest  ${ACCOUNTS[0].email}
  Host   ${ACCOUNTS[1].email}
  Admin  ${ACCOUNTS[2].email}

  All three use SEED_DEMO_PASSWORD from .env.local.

  Next: register the JWT role hook, or every role-gated policy will deny.
  See docs/ROLE-TESTING.md §2.
`);
}

main().catch((err) => {
  console.error(`\n  ✗ Seed failed: ${err.message}\n`);
  process.exit(1);
});

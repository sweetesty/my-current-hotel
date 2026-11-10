/**
 * load-test-booking.ts — can two guests book the last room at the same instant?
 *
 *   node --import ./scripts/ts-resolve.mjs scripts/load-test-booking.ts
 *
 * The anti-double-booking control is a GiST exclusion constraint, not
 * application logic. That is the right design, but "right in theory" and
 * "holds under contention" are different claims and only one of them can be
 * tested.
 *
 * This fires N genuinely simultaneous inserts for the SAME unit over the SAME
 * dates and asserts that exactly one survives. A single survivor means the
 * constraint works. Two or more means the platform can sell a room twice,
 * which is the most expensive bug a booking engine can have.
 *
 * Runs directly against the database rather than through the HTTP API, so it
 * tests the constraint itself without rate limiting in the way.
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env: Record<string, string> = {};
for (const line of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
  if (m) env[m[1]!] = m[2]!;
}

const REF = env.NEXT_PUBLIC_SUPABASE_URL!.replace(/^https:\/\//, "").split(".")[0]!;
const TOKEN = env.SUPABASE_ACCESS_TOKEN!;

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

const CONCURRENCY = 12;
const TAG = "LOADTEST";

console.log(`\nConcurrent booking test — ${CONCURRENCY} simultaneous attempts\n`);

// A real unit, and dates far enough out that no seeded booking touches them.
const [target] = await sql(`
  select u.id as unit_id, p.id as property_id, p.host_id, p.currency
  from public.units u
  join public.properties p on p.id = u.property_id
  where p.status = 'published'
  limit 1;`);

if (!target) {
  console.error("No published unit to test against. Run the seed first.");
  process.exit(1);
}

const [guest] = await sql(`select id from public.profiles limit 1;`);

const CHECK_IN = "2027-06-01";
const CHECK_OUT = "2027-06-05";

// Clean up anything a previous run left behind.
await sql(`delete from public.bookings where booking_ref like '${TAG}-%';`);

// An instance is required: the exclusion constraint keys on instance_id, so
// without one every row has NULL there and the constraint does not apply.
// That is correct — an unallocated hold blocks nothing — but it means a test
// that omits it proves nothing.
const [instance] = await sql(`
  insert into public.unit_instances (unit_id, label)
  values ('${target.unit_id}'::uuid, '${TAG}-instance')
  on conflict do nothing
  returning id;`);

const instanceId =
  instance?.id ??
  (await sql(`select id from public.unit_instances where unit_id='${target.unit_id}'::uuid limit 1;`))[0]?.id;

if (!instanceId) {
  console.error("Could not obtain a unit instance to contend over.");
  process.exit(1);
}

/** One booking attempt. Resolves to true if this one won the race. */
async function attempt(i: number): Promise<{ won: boolean; error?: string }> {
  try {
    await sql(`
      insert into public.bookings (
        booking_ref, property_id, unit_id, instance_id, guest_id, host_id,
        status, payment_status, stay_range, check_in, check_out,
        adults, listing_currency, charge_currency, price_breakdown,
        total_minor, host_payout_minor, platform_revenue_minor,
        cancellation_policy_snapshot
      ) values (
        '${TAG}-${i}', '${target.property_id}'::uuid, '${target.unit_id}'::uuid,
        '${instanceId}'::uuid, '${guest!.id}'::uuid, '${target.host_id}'::uuid,
        'confirmed'::booking_status, 'succeeded'::payment_status,
        daterange('${CHECK_IN}'::date, '${CHECK_OUT}'::date, '[)'),
        '${CHECK_IN}'::date, '${CHECK_OUT}'::date,
        2, '${target.currency}', '${target.currency}', '{}'::jsonb,
        100000, 88000, 12000, '{}'::jsonb
      );`);
    return { won: true };
  } catch (err) {
    return { won: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// Promise.all, not a loop: these have to be genuinely in flight together.
// Awaiting each in turn would test nothing but sequential inserts.
const results = await Promise.all(
  Array.from({ length: CONCURRENCY }, (_, i) => attempt(i)),
);

const winners = results.filter((r) => r.won).length;
const losers = results.filter((r) => !r.won);

// 23P01 is exclusion_violation — the constraint doing precisely its job.
const byConstraint = losers.filter((r) => /23P01|exclusion|bookings_no_overlap/i.test(r.error ?? "")).length;
const byOther = losers.length - byConstraint;

console.log(`  attempts              ${CONCURRENCY}`);
console.log(`  succeeded             ${winners}`);
console.log(`  blocked by constraint ${byConstraint}`);
console.log(`  failed for other reasons ${byOther}`);

if (byOther > 0) {
  console.log(`\n  sample non-constraint error:\n    ${losers.find((r) => !/23P01|exclusion/i.test(r.error ?? ""))?.error}`);
}

const [{ count }] = (await sql(
  `select count(*)::int as count from public.bookings where booking_ref like '${TAG}-%';`,
)) as { count: number }[];

console.log(`  rows actually in the table ${count}`);

// Clean up: the test booking must not linger as real inventory.
await sql(`delete from public.bookings where booking_ref like '${TAG}-%';`);
await sql(`delete from public.unit_instances where label = '${TAG}-instance';`);

const passed = winners === 1 && count === 1;
console.log(
  passed
    ? `\n\x1b[32mPASS — exactly one booking survived ${CONCURRENCY} simultaneous attempts.\x1b[0m\n`
    : `\n\x1b[31mFAIL — ${count} bookings exist for the same instance and dates.\x1b[0m\n`,
);
process.exit(passed ? 0 : 1);

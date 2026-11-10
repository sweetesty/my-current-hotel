#!/usr/bin/env node
/**
 * verify-page-content.mjs — does a migrated page still show the right thing?
 *
 *   node scripts/verify-page-content.mjs
 *
 * Grepping the raw response is unreliable: Next splits text across React
 * Server Component payload boundaries, so "Ikoyi, Lagos" arrives as
 * `Ikoyi, \",\"Lagos` and a naive search reports it missing when it is
 * rendered perfectly.
 *
 * This strips tags and unescapes the payload before searching, so it checks
 * what a READER sees rather than how the bytes happen to be chunked. Three
 * false alarms during the room-page migration are why it exists.
 */

const APP = `http://localhost:${process.env.PORT ?? 3001}`;

/** Response bytes → roughly what a reader sees. */
function visibleText(html) {
  return html
    // RSC payloads embed text as escaped JSON fragments.
    .replace(/\\"/g, '"')
    .replace(/\\n/g, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    /**
     * Strip the payload's own quoting, but NOT commas.
     *
     * The first version of this removed commas too, and then reported
     * "Ikoyi, Lagos" missing from a page that rendered it perfectly — the
     * checker had turned it into "Ikoyi Lagos". A verifier that mangles the
     * text it is verifying is worse than no verifier, because it sends you
     * looking for a bug that is in the test.
     */
    .replace(/[\\"]+/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

const CASES = [
  {
    path: "/rooms/the-ikoyi-house-boutique-hotel-2m8p5t",
    label: "listing detail (Supabase)",
    expect: [
      "The Ikoyi House",
      "Ikoyi, Lagos",
      "hosted by Chidinma",
      "Instant book",
      "Superhost",
    ],
  },
  {
    path: "/rooms/riad-dar-nour-medina-marrakech-1q5e7u",
    label: "listing detail, second market",
    expect: ["Riad Dar Nour", "Medina, Marrakech", "Morocco"],
  },
  {
    path: "/",
    label: "homepage (Supabase catalogue)",
    expect: ["Lagos", "Popular", "Car rentals"],
  },
  {
    path: "/search?place=lagos",
    label: "search filtered to one city",
    expect: ["Ikoyi House"],
    /**
     * Property TITLES, not city names.
     *
     * The first version of this rejected "Marrakech", "Cape Town" and
     * "Zanzibar" and failed — because the FOOTER lists every destination as
     * "Stays in Marrakech". The filter was working perfectly; the assertion
     * was matching site furniture.
     *
     * A listing title appears only where a listing is rendered, so it cannot
     * be confused with navigation.
     */
    reject: ["Riad Dar Nour", "Warehouse loft", "Beach bungalow"],
  },
  {
    path: "/search?superhost=1",
    label: "superhost filter",
    // The filter reads a Set built from public_profiles, not from the
    // property row — a query layer bug would silently return everything.
    expect: ["stays"],
  },
];

/**
 * Map pins must not be at Null Island.
 *
 * Checked as raw response text rather than visible text, because coordinates
 * live in the RSC payload and never render as words. This has broken twice —
 * once on the listing page, once on the search map — because the query layer
 * leaves lat/lng at 0 and a caller forgot to fetch the real values. Both times
 * it looked like a map bug.
 */
const COORDINATE_CASES = [
  {
    path: "/search?place=lagos",
    label: "search map pins are in Lagos",
    // Lagos sits near 6.4N, 3.4E. Anything at 0,0 is the Gulf of Guinea.
    nearby: /6\.[34][0-9]{2,}/,
  },
  {
    path: "/rooms/the-ikoyi-house-boutique-hotel-2m8p5t",
    label: "listing map pin is in Lagos",
    nearby: /6\.[34][0-9]{2,}/,
  },
];

let failures = 0;

console.log(`\nChecking rendered content against ${APP}\n`);

for (const testCase of CASES) {
  const res = await fetch(`${APP}${testCase.path}`, { signal: AbortSignal.timeout(120_000) });
  const text = visibleText(await res.text());

  if (res.status !== 200) {
    failures++;
    console.log(`  \x1b[31mFAIL\x1b[0m  ${testCase.label} — HTTP ${res.status}`);
    continue;
  }

  const missing = testCase.expect.filter((phrase) => !text.includes(phrase));

  /**
   * `reject` matters as much as `expect`.
   *
   * A filtered search that still renders is not a working filter. Checking
   * only for what SHOULD appear would pass a page that returns the entire
   * catalogue regardless of the query.
   */
  const leaked = (testCase.reject ?? []).filter((phrase) => text.includes(phrase));

  if (missing.length || leaked.length) {
    failures++;
    console.log(`  \x1b[31mFAIL\x1b[0m  ${testCase.label}`);
    for (const m of missing) console.log(`          missing: "${m}"`);
    for (const l of leaked) console.log(`          should NOT be present: "${l}"`);
  } else {
    const checks = testCase.expect.length + (testCase.reject?.length ?? 0);
    console.log(`  \x1b[32mPASS\x1b[0m  ${testCase.label} — ${checks} assertion(s)`);
  }
}

/* -------------------------------------------------- coordinate checks --- */

console.log();

for (const testCase of COORDINATE_CASES) {
  const raw = await (
    await fetch(`${APP}${testCase.path}`, { signal: AbortSignal.timeout(120_000) })
  ).text();

  const hasReal = testCase.nearby.test(raw);
  const hasNullIsland = /"lat":0[,}]|"lng":0[,}]/.test(raw);

  const pass = hasReal && !hasNullIsland;
  if (!pass) failures++;

  console.log(
    `  ${pass ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${testCase.label}` +
      (pass ? "" : ` — real coords: ${hasReal}, Null Island present: ${hasNullIsland}`),
  );
}

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed.\x1b[0m\n`
    : `\n\x1b[32mMigrated pages render the expected content.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

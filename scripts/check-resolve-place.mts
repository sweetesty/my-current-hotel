/**
 * Does a destination the guest actually picked resolve to a city?
 *
 * The field now stores the full "Lagos, Nigeria" label rather than chopping
 * the country off, so resolvePlace has to understand that form — otherwise
 * every search from the suggestion list silently degrades to a loose text
 * match and returns the wrong set.
 */
import { resolvePlace } from "../src/lib/data/destinations";

const cases = [
  "Lagos, Nigeria",
  "lagos",
  "  Accra, Ghana  ",
  "Nigeria",
  "Somewhere that does not exist",
];

let failures = 0;

for (const q of cases) {
  const r = resolvePlace(q);
  const expected = q.includes(",") || q.toLowerCase().trim() === "lagos" ? "city" : null;
  const ok = expected === null || r?.kind === expected;
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${JSON.stringify(q).padEnd(32)} → ${r?.kind} ${r?.value ?? ""}`);
}

process.exit(failures === 0 ? 0 : 1);

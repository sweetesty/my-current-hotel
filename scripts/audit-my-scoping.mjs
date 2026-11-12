#!/usr/bin/env node
/**
 * Does every "my" query actually say whose?
 *
 * getMyProperties() selected every non-deleted property and relied on RLS.
 * The policy on properties deliberately lets anyone read a PUBLISHED listing
 * — that is what makes the catalogue public — so "my properties" returned
 * all ten listings on the platform. A host with none of their own was shown
 * somebody else's Accra guesthouse in their calendar, priced in cedis, and
 * could have blocked its dates.
 *
 * RLS was doing its job. The mistake was assuming a policy written to protect
 * rows would also answer a question about ownership. Those are different
 * questions, and only the second one makes a screen correct.
 *
 * This flags any getMy* query whose body never narrows to the caller. It
 * cannot prove correctness — a query might scope through an RPC or a join
 * this does not recognise — so it is a prompt to look, not a verdict.
 *
 *   node scripts/audit-my-scoping.mjs
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "src/server/queries");

/** Ways a query can legitimately narrow to the signed-in person. */
const SCOPED = [
  "auth.getClaims",      // reads the caller, then filters
  "getSession",
  "session.userId",
  "userId",
  ".rpc(",               // a SECURITY DEFINER function scoping internally
  "requireMyProfile",
];

let flagged = 0;
let checked = 0;

for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
  const source = readFileSync(join(dir, file), "utf8");

  for (const match of source.matchAll(/export const (getMy\w+) = cache\(/g)) {
    const name = match[1];

    // The function body, to its closing `});` at column 0.
    const start = match.index;
    const end = source.indexOf("\n});", start);
    const body = source.slice(start, end === -1 ? source.length : end);

    checked++;

    if (SCOPED.some((signal) => body.includes(signal))) continue;

    flagged++;
    const line = source.slice(0, start).split("\n").length;
    console.log(`\x1b[31mUNSCOPED\x1b[0m  src/server/queries/${file}:${line}  ${name}()`);
  }
}

console.log(
  flagged === 0
    ? `\n\x1b[32mOK\x1b[0m ${checked} "my" queries checked, each narrows to the caller`
    : `\n${flagged} of ${checked} never narrow to the caller — read each one`,
);

process.exit(flagged === 0 ? 0 : 1);

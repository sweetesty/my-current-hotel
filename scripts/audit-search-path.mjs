#!/usr/bin/env node
/**
 * audit-search-path.mjs
 *
 * Finds functions that pin `search_path = ''` but then name a public table
 * without qualifying it. Postgres accepts these at CREATE time — the body is
 * only parsed, not resolved — so they fail at RUNTIME with 42P01 instead.
 *
 * That is a nasty failure mode: the migration reports success and the breakage
 * surfaces later as "Database error creating new user" or an empty JWT claim.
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
const REF = env.NEXT_PUBLIC_SUPABASE_URL.replace(/^https:\/\//, "").split(".")[0];

const q = async (sql) => {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: sql }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.message ?? JSON.stringify(j));
  return j;
};

const tables = (await q(`select tablename as t from pg_tables where schemaname='public'
                         union select table_name from information_schema.views where table_schema='public'`))
  .map((r) => r.t);

/** Enum type names, for the unqualified-cast check below. */
const enums = (
  await q(`select t.typname as t
           from pg_type t join pg_namespace n on n.oid = t.typnamespace
           where n.nspname = 'public' and t.typtype = 'e'`)
).map((r) => r.t);

const fns = await q(`
  select n.nspname as sch, p.proname as name, p.prosrc as src,
         coalesce(array_to_string(p.proconfig, ','), '') as cfg
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('app','public') and p.prokind = 'f'`);

const findings = [];

for (const f of fns) {
  // Only functions that actually pin an EMPTY search path are at risk.
  if (!/search_path=("")?$/.test(f.cfg) && f.cfg !== "search_path=") continue;

  // Strip line comments, block comments and string literals: prose like
  // "see the bookings table" must not count as a reference.
  const src = f.src
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'[^']*'/g, "''");

  for (const t of tables) {
    // A bare table name directly after from/join/into/update, not preceded by
    // a dot (which would mean it is already qualified).
    const re = new RegExp(`(?:^|[^.\\w])(from|join|into|update)\\s+(?:only\\s+)?${t}(?![\\w.])`, "i");
    if (re.test(src)) findings.push({ fn: `${f.sch}.${f.name}`, table: t });
  }

  /**
   * Unqualified ENUM casts.
   *
   * Added after a blocking defect this checker missed entirely: every booking
   * failed with 42804 because create_booking_hold inserted 'hold' and
   * 'requires_payment' as plain text. Under an empty search_path a literal
   * cannot resolve to an enum type, and a cast to a bare type name cannot
   * resolve either.
   *
   * Only `::type` casts are checked. A bare literal being INSERTED also fails,
   * but matching those reliably would need to parse the statement and know the
   * target column's type — and a checker that guesses produces noise. The cast
   * form is unambiguous.
   */
  for (const e of enums) {
    const re = new RegExp(`::\\s*${e}(?![\\w.])`, "i");
    if (re.test(src)) findings.push({ fn: `${f.sch}.${f.name}`, table: `::${e} (enum cast)` });
  }
}

console.log(`\nScanned ${fns.length} functions, ${tables.length} public relations.\n`);
if (!findings.length) {
  console.log("\x1b[32mNo unqualified references found.\x1b[0m\n");
} else {
  console.log(`\x1b[31m${findings.length} unqualified reference(s):\x1b[0m\n`);
  for (const f of findings) console.log(`  ${f.fn.padEnd(34)} -> ${f.table}`);
  console.log();
  process.exitCode = 1;
}

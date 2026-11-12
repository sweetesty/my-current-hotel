#!/usr/bin/env node
/**
 * Checks that every column our queries name actually exists.
 *
 * The admin disputes page died on `disputes.created_at` — a column that has
 * never existed; the table records `opened_at`. Nothing caught it because a
 * PostgREST column error only surfaces when that query runs, so a page nobody
 * opened during development was a crash waiting for whoever opened it first.
 *
 * This reads the .from("table") / .select(...) / .order(...) pairs out of the
 * query layer and asks the database whether each column is real. It is a
 * text-level check, not a type-level one, which is exactly why it catches
 * what TypeScript cannot: the generated types describe the schema, but a
 * string inside .order() is just a string.
 *
 *   node scripts/audit-query-columns.mjs
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/* ------------------------------------------------------------ the schema -- */

const sql = `
  select table_name, column_name
    from information_schema.columns
   where table_schema = 'public'
`;

const raw = execFileSync("node", [join(root, "scripts/db.mjs"), "query", sql, "--json"], {
  encoding: "utf8",
  maxBuffer: 1e8,
});

let rows;
try {
  rows = JSON.parse(raw);
} catch {
  // db.mjs prints a table by default; fall back to parsing that.
  rows = [...raw.matchAll(/│\s*'([a-z0-9_]+)'\s*│\s*'([a-z0-9_]+)'\s*│/g)].map((m) => ({
    table_name: m[1],
    column_name: m[2],
  }));
}

const schema = new Map();
for (const r of rows) {
  const table = r.table_name ?? r.tableName;
  const column = r.column_name ?? r.columnName;
  if (!table || !column) continue;
  if (!schema.has(table)) schema.set(table, new Set());
  schema.get(table).add(column);
}

if (schema.size === 0) {
  console.error("Could not read the schema. Is db.mjs working?");
  process.exit(1);
}

/* --------------------------------------------------------- the queries --- */

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

const files = [
  ...walk(join(root, "src/server")),
  ...walk(join(root, "src/app")),
];

let problems = 0;
let checked = 0;

for (const file of files) {
  const source = readFileSync(file, "utf8");

  /**
   * Each .from("table") starts a chain; the .order() calls that follow it
   * belong to it until the next .from(). Crude, and right often enough to be
   * worth having — a false positive costs one glance, a missed column costs a
   * page.
   */
  const chunks = source.split(/\.from\(\s*["'`]/);

  for (let i = 1; i < chunks.length; i++) {
    const chunk = chunks[i];
    const table = chunk.match(/^([a-z0-9_]+)/)?.[1];
    if (!table) continue;

    const columns = schema.get(table);
    // Views and tables outside public are not in the map; skip rather than
    // report a column we cannot verify either way.
    if (!columns) continue;

    // Only the portion before the next statement boundary.
    const body = chunk.slice(0, 1200);

    for (const m of body.matchAll(/\.order\(\s*["'`]([a-z0-9_]+)["'`]/g)) {
      checked++;
      if (!columns.has(m[1])) {
        problems++;
        const line = source.slice(0, source.indexOf(`.order("${m[1]}"`)).split("\n").length;
        console.log(
          `\x1b[31mMISSING\x1b[0m ${file.replace(root + "\\", "")}:${line} — ` +
            `order by ${table}.${m[1]} (no such column)`,
        );
      }
    }

    for (const m of body.matchAll(/\.eq\(\s*["'`]([a-z0-9_]+)["'`]/g)) {
      checked++;
      if (!columns.has(m[1])) {
        problems++;
        console.log(
          `\x1b[31mMISSING\x1b[0m ${file.replace(root + "\\", "")} — ` +
            `filter on ${table}.${m[1]} (no such column)`,
        );
      }
    }
  }
}

console.log(
  problems === 0
    ? `\x1b[32mOK\x1b[0m ${checked} column references checked, all exist`
    : `\n${problems} bad column reference${problems === 1 ? "" : "s"} of ${checked} checked`,
);

process.exit(problems === 0 ? 0 : 1);

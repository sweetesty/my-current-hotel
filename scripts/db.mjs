#!/usr/bin/env node
/**
 * db.mjs — run SQL against the hosted Supabase project.
 *
 * Uses the Management API rather than psql, because psql is not a dependency we
 * want to require on every machine. Auth is SUPABASE_ACCESS_TOKEN (sbp_...),
 * which is ACCOUNT-WIDE: it can reach every project on the account, not just
 * this one. Never ship it to a client, a CI log, or a browser bundle.
 *
 *   node scripts/db.mjs query "select 1"      -- ad-hoc
 *   node scripts/db.mjs file path/to.sql      -- one file
 *   node scripts/db.mjs migrate               -- every migration, in order
 *   node scripts/db.mjs diagnose              -- the preflight check
 */

import { readFileSync, readdirSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// --- env ---------------------------------------------------------------
// Read .env.local directly. Next.js loads it for the app, but this script
// runs outside Next, so nothing else would populate process.env.
const env = {};
for (const line of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
  if (m) env[m[1]] = m[2];
}

const TOKEN = env.SUPABASE_ACCESS_TOKEN;
const REF = (env.NEXT_PUBLIC_SUPABASE_URL ?? "")
  .replace(/^https:\/\//, "")
  .split(".")[0];

if (!TOKEN) die("SUPABASE_ACCESS_TOKEN missing from .env.local");
if (!REF) die("NEXT_PUBLIC_SUPABASE_URL missing or malformed in .env.local");

function die(msg) {
  console.error(`\x1b[31m${msg}\x1b[0m`);
  process.exit(1);
}

/** Execute one SQL string. Returns the result rows. Throws on SQL error. */
async function run(sql) {
  const res = await fetch(
    `https://api.supabase.com/v1/projects/${REF}/database/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: sql }),
    },
  );

  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }

  if (!res.ok) {
    // The API returns Postgres errors in `message`, carrying the SQLSTATE and
    // often a character offset. Surfacing it verbatim beats a generic failure.
    const err = new Error(body?.message ?? body?.error ?? text);
    err.status = res.status;
    throw err;
  }
  return body;
}

// --- commands ----------------------------------------------------------

async function cmdQuery(sql) {
  console.table(await run(sql));
}

/**
 * Tell PostgREST to re-read the schema.
 *
 * PostgREST caches the database schema and only reloads on this NOTIFY (or a
 * restart). Until it does, a column or function added by a migration does not
 * exist as far as the API is concerned — and the error it returns for one has
 * an EMPTY message, so the app logs a bare `""` and the cause is invisible.
 *
 * That cost real time on `notification_outbox.read_at`: the migration applied
 * cleanly, the column was there in psql, and every request through PostgREST
 * failed silently. Doing it automatically after each migration means the API
 * and the database can never disagree about what exists.
 */
async function reloadSchemaCache() {
  try {
    await run("notify pgrst, 'reload schema';");
  } catch (e) {
    // Not fatal: the migration itself already succeeded, and a stale cache is
    // recoverable by running this again. Worth saying out loud, though.
    console.warn(`  \x1b[33mschema cache reload failed: ${e.message}\x1b[0m`);
  }
}

async function cmdFile(path) {
  const sql = readFileSync(join(root, path), "utf8");
  process.stdout.write(`  ${basename(path).padEnd(34)}`);
  try {
    await run(sql);
    console.log("\x1b[32mok\x1b[0m");
    await reloadSchemaCache();
    return true;
  } catch (e) {
    console.log("\x1b[31mFAILED\x1b[0m");
    console.error(`\n\x1b[31m${e.message}\x1b[0m\n`);
    return false;
  }
}

async function cmdMigrate() {
  const dir = join(root, "supabase", "migrations");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort(); // 0001_, 0002_, ... — numeric prefixes make lexical order correct

  console.log(`\nApplying ${files.length} migrations to ${REF}\n`);
  for (const f of files) {
    const ok = await cmdFile(join("supabase", "migrations", f));
    // Stop at the first failure. Later migrations assume earlier ones landed,
    // so continuing would bury the real error under a cascade of noise.
    if (!ok) process.exit(1);
  }
  // Once at the end rather than per file — a full run applies dozens.
  await reloadSchemaCache();
  console.log("\n\x1b[32mAll migrations applied.\x1b[0m\n");
}

async function cmdDiagnose() {
  const rows = await run(readFileSync(join(root, "supabase", "diagnostics.sql"), "utf8"));
  console.log();
  for (const [k, v] of Object.entries(rows[0] ?? {})) {
    const bad = v === false;
    const colour = bad ? "\x1b[31m" : typeof v === "boolean" ? "\x1b[32m" : "";
    console.log(`  ${k.padEnd(24)} ${colour}${v}\x1b[0m`);
  }
  console.log();
}

const [cmd, arg] = process.argv.slice(2);
const commands = {
  query: () => cmdQuery(arg),
  file: () => cmdFile(arg),
  migrate: cmdMigrate,
  diagnose: cmdDiagnose,
};

if (!commands[cmd]) die(`usage: node scripts/db.mjs <query|file|migrate|diagnose> [arg]`);

commands[cmd]().catch((e) => die(e.message));

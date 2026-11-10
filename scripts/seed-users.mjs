#!/usr/bin/env node
/**
 * seed-users.mjs — create the three demo accounts as REAL Supabase users.
 *
 * The sign-in page offers guest / host / admin one-click logins. Until now
 * those were sample-data objects with no auth record behind them, so signing
 * in showed a success toast and the middleware immediately bounced you back.
 *
 * Idempotent: existing users are updated, not duplicated.
 *
 * Passwords come from SEED_DEMO_PASSWORD. Never point this at production —
 * it mints an admin_super account.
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

const URL = env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const REF = URL.replace(/^https:\/\//, "").split(".")[0];
const PASSWORD = env.SEED_DEMO_PASSWORD;

if (!PASSWORD || PASSWORD.length < 12) {
  console.error("SEED_DEMO_PASSWORD missing or too short in .env.local");
  process.exit(1);
}

const sql = async (query) => {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.message ?? JSON.stringify(j));
  return j;
};

const auth = (path, init = {}) =>
  fetch(`${URL}/auth/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json", ...init.headers },
  }).then((r) => r.json());

const ACCOUNTS = [
  { email: env.SEED_GUEST_EMAIL, name: "Adaeze Nwosu",  roles: ["guest"] },
  { email: env.SEED_HOST_EMAIL,  name: "Tunde Bakare",  roles: ["guest", "host"] },
  { email: env.SEED_ADMIN_EMAIL, name: "Emeka Okafor",  roles: ["guest", "admin_super"] },
];

console.log(`\nSeeding ${ACCOUNTS.length} demo users into ${REF}\n`);

for (const acct of ACCOUNTS) {
  // Look up by email first so re-running updates rather than erroring.
  const existing = await auth(`admin/users?filter=${encodeURIComponent(acct.email)}`);
  let user = existing?.users?.find((u) => u.email === acct.email);

  if (user) {
    user = await auth(`admin/users/${user.id}`, {
      method: "PUT",
      body: JSON.stringify({ password: PASSWORD, email_confirm: true }),
    });
  } else {
    user = await auth("admin/users", {
      method: "POST",
      body: JSON.stringify({
        email: acct.email,
        password: PASSWORD,
        email_confirm: true,
        user_metadata: { display_name: acct.name },
      }),
    });
  }

  if (!user?.id) {
    console.error(`  \x1b[31mFAILED\x1b[0m ${acct.email}: ${JSON.stringify(user)}`);
    process.exitCode = 1;
    continue;
  }

  // The signup trigger grants 'guest'. Anything beyond that is granted here,
  // via SQL rather than an RPC, because admin_super cannot be self-granted by
  // design and there is no existing admin to grant it.
  const extra = acct.roles.filter((r) => r !== "guest");
  if (extra.length) {
    await sql(`
      insert into public.user_roles (user_id, role)
      select '${user.id}'::uuid, r::user_role
      from unnest(array[${extra.map((r) => `'${r}'`).join(",")}]) as r
      on conflict (user_id, role) do update set revoked_at = null;`);
  }
  await sql(`update public.profiles set display_name = '${acct.name.replace(/'/g, "''")}' where id = '${user.id}'::uuid;`);

  const have = await sql(`select array_agg(role::text order by role) as roles
                          from public.user_roles where user_id='${user.id}'::uuid and revoked_at is null;`);
  console.log(`  \x1b[32mok\x1b[0m  ${acct.email.padEnd(36)} ${acct.name.padEnd(16)} ${have[0].roles}`);
}

console.log(`\nPassword for all three: SEED_DEMO_PASSWORD in .env.local\n`);

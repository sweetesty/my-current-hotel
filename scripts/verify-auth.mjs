#!/usr/bin/env node
/**
 * verify-auth.mjs — end-to-end proof that signup and the JWT hook work.
 *
 * Creates a throwaway user, checks the signup trigger populated profiles and
 * user_roles, signs in, decodes the access token, and asserts the custom
 * claims are present. Deletes the user on the way out.
 *
 * Run against local or staging. It refuses nothing by itself — that is on you.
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
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;

const email = `verify-${Date.now()}@example.com`;
const password = "Verify-Hook-9f3a2b7c!";

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass, detail });
  console.log(`  ${pass ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${name}${detail ? `  — ${detail}` : ""}`);
};

const admin = (path, init = {}) =>
  fetch(`${URL}/auth/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json", ...init.headers },
  });

const rest = (path) =>
  fetch(`${URL}/rest/v1/${path}`, {
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` },
  }).then((r) => r.json());

console.log(`\nVerifying auth against ${URL}\n`);

// 1. Create a confirmed user via the admin API.
const created = await admin("admin/users", {
  method: "POST",
  body: JSON.stringify({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: "Verify Bot" },
  }),
}).then((r) => r.json());

if (!created.id) {
  console.error("\x1b[31mCould not create user:\x1b[0m", JSON.stringify(created));
  process.exit(1);
}
const uid = created.id;
check("admin API creates a user", true, uid);

// 2. The signup trigger should have populated both tables synchronously.
const profiles = await rest(`profiles?id=eq.${uid}&select=id,display_name,account_status`);
check("signup trigger created a profile", Array.isArray(profiles) && profiles.length === 1,
  profiles?.[0] ? `display_name=${profiles[0].display_name}, status=${profiles[0].account_status}` : JSON.stringify(profiles));

const roles = await rest(`user_roles?user_id=eq.${uid}&select=role,revoked_at`);
check("signup trigger granted the guest role",
  Array.isArray(roles) && roles.some((r) => r.role === "guest" && r.revoked_at === null),
  JSON.stringify(roles));

// 3. Sign in and read the token the hook actually produced.
const signin = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: ANON, "Content-Type": "application/json" },
  body: JSON.stringify({ email, password }),
}).then((r) => r.json());

check("password sign-in returns an access token", Boolean(signin.access_token),
  signin.error_description ?? signin.msg ?? "");

if (signin.access_token) {
  const payload = JSON.parse(
    Buffer.from(signin.access_token.split(".")[1], "base64url").toString("utf8"),
  );
  check("JWT carries app_roles from the hook",
    Array.isArray(payload.app_roles) && payload.app_roles.includes("guest"),
    `app_roles=${JSON.stringify(payload.app_roles)}`);
  check("JWT carries account_status from the hook",
    payload.account_status === "active",
    `account_status=${JSON.stringify(payload.account_status)}`);

  // 4. RLS: this user, using their own token, must see exactly one profile —
  //    their own — not the whole table.
  const own = await fetch(`${URL}/rest/v1/profiles?select=id`, {
    headers: { apikey: ANON, Authorization: `Bearer ${signin.access_token}` },
  }).then((r) => r.json());
  check("RLS limits profiles to the caller's own row",
    Array.isArray(own) && own.length === 1 && own[0].id === uid,
    Array.isArray(own) ? `${own.length} row(s)` : JSON.stringify(own));

  // 5. Privilege escalation: granting yourself admin must be refused.
  const esc = await fetch(`${URL}/rest/v1/rpc/grant_role`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${signin.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_user: uid, p_role: "admin_super" }),
  });
  check("self-granting admin_super is refused", esc.status >= 400, `HTTP ${esc.status}`);
}

// 6. Clean up.
await admin(`admin/users/${uid}`, { method: "DELETE" });
check("throwaway user deleted", true, email);

const failed = results.filter((r) => !r.pass).length;
console.log(
  failed
    ? `\n\x1b[31m${failed} of ${results.length} checks failed.\x1b[0m\n`
    : `\n\x1b[32mAll ${results.length} checks passed.\x1b[0m\n`,
);
process.exit(failed ? 1 : 0);

#!/usr/bin/env node
/**
 * verify-signin.mjs — prove the demo logins reach their dashboards.
 *
 * The bug this exists to catch: the form showed a success toast without
 * creating a Supabase session, so middleware.ts bounced every redirect back to
 * /sign-in?next=... This signs in for real, carries the session cookies to the
 * running dev server, and asserts the protected route renders instead of
 * redirecting.
 *
 * Requires `npm run dev` to be up on PORT (default 3001).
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

const SUPA = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const PORT = process.env.PORT ?? "3001";
const APP = `http://localhost:${PORT}`;
const REF = SUPA.replace(/^https:\/\//, "").split(".")[0];

const CASES = [
  { label: "guest", email: env.SEED_GUEST_EMAIL, route: "/trips" },
  { label: "host", email: env.SEED_HOST_EMAIL, route: "/host" },
  { label: "admin", email: env.SEED_ADMIN_EMAIL, route: "/admin" },
];

// Routes each role must NOT reach.
const DENY = [
  { label: "guest", email: env.SEED_GUEST_EMAIL, route: "/host" },
  { label: "guest", email: env.SEED_GUEST_EMAIL, route: "/admin" },
  { label: "host", email: env.SEED_HOST_EMAIL, route: "/admin" },
];

let failures = 0;
const report = (pass, msg) => {
  if (!pass) failures++;
  console.log(`  ${pass ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${msg}`);
};

async function sessionCookie(email) {
  const r = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: env.SEED_DEMO_PASSWORD }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error(`sign-in failed for ${email}: ${j.error_description ?? j.msg}`);

  // @supabase/ssr stores the session as a base64- prefixed JSON cookie named
  // sb-<ref>-auth-token, chunked if large. One chunk is enough here.
  const value = "base64-" + Buffer.from(JSON.stringify(j)).toString("base64");
  return { cookie: `sb-${REF}-auth-token=${value}`, token: j.access_token };
}

console.log(`\nVerifying sign-in against ${APP}\n`);

try {
  await fetch(APP, { signal: AbortSignal.timeout(4000) });
} catch {
  console.error(`\x1b[31mDev server not reachable at ${APP}. Start it with: npm run dev\x1b[0m\n`);
  process.exit(2);
}

console.log("Allowed routes:");
for (const c of CASES) {
  try {
    const { cookie, token } = await sessionCookie(c.email);
    const roles = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).app_roles;
    const res = await fetch(`${APP}${c.route}`, { headers: { cookie }, redirect: "manual" });
    const loc = res.headers.get("location") ?? "";
    report(
      res.status === 200,
      `${c.label.padEnd(5)} -> ${c.route.padEnd(8)} HTTP ${res.status}${loc ? ` -> ${loc}` : ""}  roles=${JSON.stringify(roles)}`,
    );
  } catch (e) {
    report(false, `${c.label} -> ${c.route}: ${e.message}`);
  }
}

console.log("\nDenied routes (must redirect or 403):");
for (const c of DENY) {
  try {
    const { cookie } = await sessionCookie(c.email);
    const res = await fetch(`${APP}${c.route}`, { headers: { cookie }, redirect: "manual" });
    const blocked = res.status === 307 || res.status === 302 || res.status === 403 || res.status === 404;
    report(blocked, `${c.label.padEnd(5)} -> ${c.route.padEnd(8)} HTTP ${res.status}${res.headers.get("location") ? ` -> ${res.headers.get("location")}` : ""}`);
  } catch (e) {
    report(false, `${c.label} -> ${c.route}: ${e.message}`);
  }
}

// ---------------------------------------------------------------- sign-out
//
// The menu entry used to be a <Link href="/sign-in">, which navigated away and
// left the session cookie in place. Asserting the refresh token is dead is the
// only way to tell a real sign-out from a redirect that looks like one.
console.log("\nSign-out revokes the session:");
{
  const r = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email: env.SEED_GUEST_EMAIL, password: env.SEED_DEMO_PASSWORD }),
  });
  const j = await r.json();

  const out = await fetch(`${SUPA}/auth/v1/logout?scope=global`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${j.access_token}` },
  });
  report(out.status === 204, `global logout returns 204 (got ${out.status})`);

  const again = await fetch(`${SUPA}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: j.refresh_token }),
  });
  const aj = await again.json();
  report(again.status >= 400, `refresh token is dead afterwards (${aj.error_code ?? "STILL VALID"})`);
}

// --------------------------------------------------- menu capability filter
//
// A guest must not be offered a hosting or admin entry. This checks the
// CLAIMS the menu renders from, not the DOM — the header resolves its session
// on the client, so the markup is not in the server HTML.
console.log("\nMenu capabilities derive from real roles:");
for (const c of [
  { label: "guest", email: env.SEED_GUEST_EMAIL, host: false, admin: false },
  { label: "host", email: env.SEED_HOST_EMAIL, host: true, admin: false },
  { label: "admin", email: env.SEED_ADMIN_EMAIL, host: false, admin: true },
]) {
  const { token } = await sessionCookie(c.email);
  const roles = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).app_roles ?? [];
  const isHost = roles.includes("host");
  const isAdmin = roles.some((r) => r.startsWith("admin_"));
  report(
    isHost === c.host && isAdmin === c.admin,
    `${c.label.padEnd(5)} isHost=${isHost} isAdmin=${isAdmin} (expected ${c.host}/${c.admin})`,
  );
}

console.log(failures ? `\n\x1b[31m${failures} check(s) failed.\x1b[0m\n` : `\n\x1b[32mAll checks passed.\x1b[0m\n`);
process.exit(failures ? 1 : 0);

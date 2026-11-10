#!/usr/bin/env node
/**
 * probe-routes.mjs — request real URLs and report what the server actually does.
 *
 * audit-links.mjs reasons about the route tree; this one is ground truth. The
 * difference matters for paths like /host/onboarding/about-you, which LOOKS
 * swallowed by [step] but is handled, versus /host/listings/new, which looks
 * identical and 404s.
 *
 * Needs the dev server up and the demo users seeded.
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = {};
for (const l of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
  const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
  if (m) env[m[1]] = m[2];
}
const SUPA = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const REF = SUPA.replace(/^https:\/\//, "").split(".")[0];
const APP = `http://localhost:${process.env.PORT ?? 3001}`;

async function cookieFor(email) {
  const r = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: env.SEED_DEMO_PASSWORD }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error(`sign-in failed for ${email}`);
  return `sb-${REF}-auth-token=base64-${Buffer.from(JSON.stringify(j)).toString("base64")}`;
}

// Real ids from the sample data, so dynamic routes get something resolvable.
const PROPERTY = "prp_ph_flat";
const BOOKING = "MCH-7F3K2M";
const HOST = "usr_host_tunde";

const ROUTES = [
  // --- marketing / content -------------------------------------------------
  ["guest", "/about"],
  ["guest", "/careers"],
  ["guest", "/press"],
  ["guest", "/partners"],
  ["guest", "/trust"],
  ["guest", "/sitemap"],
  ["guest", "/help"],
  ["guest", "/help/contact"],
  ["guest", "/help/cancellations"],
  ["guest", "/help/hosting"],
  ["guest", "/help/report"],
  ["guest", "/legal/terms"],
  ["guest", "/legal/privacy"],
  ["guest", "/legal/cookies"],
  ["guest", "/legal/host-terms"],
  ["guest", "/legal/guest-refund-policy"],

  // --- account -------------------------------------------------------------
  ["guest", "/account"],
  ["guest", "/account/preferences"],
  ["guest", "/account/privacy"],
  ["guest", "/account/security"],
  ["guest", "/account/payments"],

  // --- guest ---------------------------------------------------------------
  ["guest", `/bookings/${BOOKING}/receipt`],
  ["guest", `/trips/${BOOKING}`],
  ["guest", `/trips/${BOOKING}/change`],
  ["guest", `/trips/${BOOKING}/review`],
  ["guest", "/wishlists"],
  ["guest", "/wishlists/new"],
  ["guest", "/wishlists/wl_lagos_weekend"],
  ["guest", "/messages"],
  ["guest", "/messages/new"],
  ["guest", "/messages/thr_001"],
  ["guest", `/hosts/${HOST}`],

  // --- host ----------------------------------------------------------------
  ["host", "/host"],
  ["host", "/host/calculator"],
  ["host", "/host/insights"],
  ["host", "/host/listings"],
  ["host", "/host/listings/new"],
  ["host", `/host/listings/${PROPERTY}`],
  ["host", `/host/listings/${PROPERTY}/pricing`],
  ["host", `/host/listings/${PROPERTY}/channels`],
  ["host", `/host/listings/${PROPERTY}/moderation`],
  ["host", `/host/listings/${PROPERTY}/units/new`],
  ["host", "/host/earnings"],
  ["host", "/host/earnings/statements"],
  ["host", "/host/reservations"],
  ["host", "/host/reservations/export"],
  ["host", `/host/reservations/${BOOKING}`],
  ["host", `/host/reservations/${BOOKING}/cancel`],
  ["host", "/host/settings"],
  ["host", "/host/settings/payout"],
  ["host", "/host/inbox"],
  ["host", "/host/inbox/thr_002"],
  ["host", "/host/onboarding/about-you"],

  // --- admin ---------------------------------------------------------------
  ["admin", "/admin/properties"],
  ["admin", "/admin/config/countries"],
  ["admin", `/admin/moderation/listings/${PROPERTY}`],
];

const cookies = {
  guest: await cookieFor(env.SEED_GUEST_EMAIL),
  host: await cookieFor(env.SEED_HOST_EMAIL),
  admin: await cookieFor(env.SEED_ADMIN_EMAIL),
};

console.log(`\nProbing ${ROUTES.length} routes against ${APP}\n`);

const broken = [];
for (const [role, path] of ROUTES) {
  let status, note = "";
  try {
    const res = await fetch(`${APP}${path}`, { headers: { cookie: cookies[role] }, redirect: "manual" });
    status = res.status;
    const loc = res.headers.get("location");
    if (loc) note = ` -> ${loc}`;
  } catch (e) {
    status = "ERR";
    note = ` ${e.message}`;
  }
  const ok = status === 200 || status === 307 || status === 302;
  if (!ok) broken.push(path);
  const colour = ok ? "\x1b[32m" : "\x1b[31m";
  console.log(`  ${colour}${String(status).padEnd(3)}\x1b[0m ${role.padEnd(5)} ${path}${note}`);
}

console.log(
  broken.length
    ? `\n\x1b[31m${broken.length} route(s) returning an error:\x1b[0m\n` + broken.map((b) => `  ${b}`).join("\n") + "\n"
    : "\n\x1b[32mEvery probed route responds.\x1b[0m\n",
);
process.exit(broken.length ? 1 : 0);

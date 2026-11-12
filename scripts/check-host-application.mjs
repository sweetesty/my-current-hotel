#!/usr/bin/env node
/**
 * Can a plain guest actually apply to host?
 *
 * The wizard called become_host(), which 0092 made raise, so every applicant
 * hit a dead end and the host_applications table was empty. This proves the
 * replacement works as the user, not as an admin — the distinction that hid
 * the upload bug for days.
 *
 * No email is sent: generate_link returns the token instead of mailing it.
 *
 *   node scripts/check-host-application.mjs <email>
 */
import { readFileSync } from "node:fs";

const env = {};
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n\r]*)"?\s*$/);
  if (m) env[m[1]] = m[2];
}

const URL_BASE = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const email = process.argv[2] ?? "queenestherajanaku@gmail.com";

const link = await (
  await fetch(`${URL_BASE}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: {
      apikey: SERVICE,
      Authorization: `Bearer ${SERVICE}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ type: "magiclink", email }),
  })
).json();

const verify = await fetch(
  `${URL_BASE}/auth/v1/verify?` +
    new URLSearchParams({ token: link.hashed_token, type: "magiclink" }),
  { headers: { apikey: ANON }, redirect: "manual" },
);

const token = new URLSearchParams(
  (verify.headers.get("location") ?? "").split("#")[1] ?? "",
).get("access_token");

if (!token) {
  console.error("could not sign in as", email);
  process.exit(1);
}

console.log(`signed in as ${email}\n`);

async function rpc(fn, body) {
  const res = await fetch(`${URL_BASE}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  console.log(
    `${res.status < 300 ? "\x1b[32mOK\x1b[0m  " : "\x1b[31mFAIL\x1b[0m"} ${fn}  ${res.status}  ${text.slice(0, 160)}`,
  );
  return res.status < 300;
}

// The call the wizard used to make. It must refuse — that is the point of 0092.
await rpc("become_host");

// The call it makes now.
const applied = await rpc("apply_to_host", {
  p_about: "Testing the application path end to end.",
  p_property_summary: "A serviced apartment in Abuja.",
});

process.exit(applied ? 0 : 1);

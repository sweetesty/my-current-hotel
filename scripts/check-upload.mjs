#!/usr/bin/env node
/**
 * Does an identity-document upload actually succeed?
 *
 * "Uploads are not still working" cannot be settled by reading the uploader.
 * The failure was an RLS refusal, which is a property of the token the
 * browser presents and the path it writes — so this signs in as a real user,
 * presents that user's own access token, and writes the exact path the
 * wizard would write.
 *
 * No email is ever sent: generate_link returns the token rather than mailing
 * it. The account used is a test account, never the address that must not
 * receive mail.
 *
 *   node scripts/check-upload.mjs <email>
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
const email = process.argv[2] ?? "estherolukorede12@gmail.com";

/* ---------------------------------------------------- a real user token --- */

const linkRes = await fetch(`${URL_BASE}/auth/v1/admin/generate_link`, {
  method: "POST",
  headers: {
    apikey: SERVICE,
    Authorization: `Bearer ${SERVICE}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ type: "magiclink", email }),
});
const link = await linkRes.json();

if (!link?.hashed_token) {
  console.error("could not generate a link:", JSON.stringify(link).slice(0, 300));
  process.exit(1);
}

const verifyRes = await fetch(`${URL_BASE}/auth/v1/verify?` + new URLSearchParams({
  token: link.hashed_token,
  type: "magiclink",
}), { headers: { apikey: ANON }, redirect: "manual" });

// The token comes back in the redirect fragment.
const location = verifyRes.headers.get("location") ?? "";
const token = new URLSearchParams(location.split("#")[1] ?? "").get("access_token");

if (!token) {
  console.error("no access token. verify returned", verifyRes.status, location.slice(0, 200));
  process.exit(1);
}

const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
console.log(`signed in as ${email}`);
console.log(`  sub  ${claims.sub}`);
console.log(`  role ${claims.role}  aal ${claims.aal ?? "-"}`);

/* ------------------------------------------------------------- upload --- */

/** A one-pixel PNG. Small, real, and valid. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

async function tryUpload(label, path, bucket = "identity-docs", upsert = true) {
  const res = await fetch(
    `${URL_BASE}/storage/v1/object/${bucket}/${path}`,
    {
      method: "POST",
      headers: {
        apikey: ANON,
        Authorization: `Bearer ${token}`,
        "Content-Type": "image/png",
        ...(upsert ? { "x-upsert": "true" } : {}),
      },
      body: PNG,
    },
  );
  const body = await res.text();
  const ok = res.status < 300;
  console.log(
    `${ok ? "\x1b[32mOK\x1b[0m  " : "\x1b[31mFAIL\x1b[0m"} ${label}  ${res.status}  ${path}`,
  );
  if (!ok) console.log(`      ${body.slice(0, 200)}`);
  return ok;
}

console.log("");
const good = await tryUpload("identity-docs, own folder", claims.sub + "/identity/front.png");
// The shape the empty-folder race produced, to confirm the policy is what
// refused it rather than something else.
await tryUpload("no user folder (the old bug)", `identity/front.png`);

/**
 * The same write against avatars, whose policy is the same shape.
 *
 * This separates "this user cannot write anywhere" from "this user cannot
 * write to identity-docs", which are different faults with different causes.
 */
await tryUpload("avatars, own folder", `${claims.sub}/avatar.png`, "avatars");

/**
 * The same bucket and folder, WITHOUT upsert, to a name that cannot exist.
 *
 * An upsert has to find out whether the object is already there, and finding
 * out is a read. identity-docs grants no read to the person who owns the
 * file — deliberately, so a stolen session cannot pull down a passport scan.
 * If this succeeds where the upsert failed, that read is the whole fault.
 */
await tryUpload(
  "no upsert, fresh name",
  `${claims.sub}/identity/probe-${claims.sub.slice(0, 8)}-${process.pid}.png`,
  "identity-docs",
  false,
);

process.exit(good ? 0 : 1);

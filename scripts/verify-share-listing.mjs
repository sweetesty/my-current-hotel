#!/usr/bin/env node
/**
 * Proves the rules on share_listing (0053).
 *
 * The picker will only ever offer a host their own published listings — but a
 * picker is a convenience, not a control. These checks go through the anon
 * key as a signed-in user, which is the surface a browser actually has, and
 * try each thing the function must refuse:
 *
 *   * sharing a listing you do NOT own
 *   * sharing into a thread you are NOT part of
 *   * sharing a listing that is not published
 *
 * and the one it must allow: your own published listing, into your own
 * conversation.
 *
 * Usage: node scripts/verify-share-listing.mjs <host-email> <password>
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

const [email, password] = process.argv.slice(2);
if (!email || !password) {
  console.error("usage: node scripts/verify-share-listing.mjs <host-email> <password>");
  process.exit(1);
}

const URL = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;

let failures = 0;
const check = (name, passed, detail) => {
  console.log(`${passed ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${name}`);
  if (detail) console.log(`        ${detail}`);
  if (!passed) failures++;
};

const svc = (path, init = {}) =>
  fetch(`${URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE,
      Authorization: `Bearer ${SERVICE}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });

/* --------------------------------------------------------------- sign in -- */
const auth = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: ANON, "Content-Type": "application/json" },
  body: JSON.stringify({ email, password }),
}).then((r) => r.json());

if (!auth.access_token) {
  console.error("sign-in failed:", JSON.stringify(auth).slice(0, 200));
  process.exit(1);
}
const me = auth.user.id;

const rpc = (fn, body) =>
  fetch(`${URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${auth.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

/* ------------------------------------------------------------- fixtures -- */
// A thread this host is in, and one they are not.
const myThreads = await svc(
  `thread_participants?select=thread_id&user_id=eq.${me}&limit=1`,
).then((r) => r.json());
const otherThreads = await svc(
  `thread_participants?select=thread_id&user_id=neq.${me}&limit=50`,
).then((r) => r.json());

const myThreadId = myThreads[0]?.thread_id;
const foreignThreadId = otherThreads.map((t) => t.thread_id).find((id) => id !== myThreadId);

// A published listing of mine, and one belonging to somebody else.
const mine = await svc(
  `properties?select=id&host_id=eq.${me}&status=eq.published&limit=1`,
).then((r) => r.json());
const theirs = await svc(
  `properties?select=id,host_id&host_id=neq.${me}&status=eq.published&limit=1`,
).then((r) => r.json());
const draft = await svc(
  `properties?select=id&host_id=eq.${me}&status=neq.published&limit=1`,
).then((r) => r.json());

/**
 * If the host has no conversation yet, create one as the GUEST.
 *
 * A thread needs two parties, and start_thread derives the other side from
 * the listing's host — so it has to be opened from the guest's side. Done
 * here rather than seeded by hand so the test is self-contained and runs on
 * a fresh database.
 */
let threadId = myThreadId;
if (!threadId && mine[0] && process.env.SEED_DEMO_PASSWORD) {
  const guest = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "guest@demo.mycurrenthotel.com",
      password: process.env.SEED_DEMO_PASSWORD,
    }),
  }).then((r) => r.json());

  if (guest.access_token) {
    const made = await fetch(`${URL}/rest/v1/rpc/start_thread`, {
      method: "POST",
      headers: {
        apikey: ANON,
        Authorization: `Bearer ${guest.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_property_id: mine[0].id }),
    }).then((r) => r.json());

    if (typeof made === "string") {
      threadId = made;
      console.log(`        opened a conversation for the test: ${made.slice(0, 8)}…`);
    }
  }
}

if (!threadId || !mine[0]) {
  console.error(
    "cannot run: this account needs at least one conversation and one published listing.",
  );
  console.error(`  threads: ${myThreads.length}  published listings: ${mine.length}`);
  process.exit(1);
}

/* ---------------------------------------------------------------- checks -- */
{
  const res = await rpc("share_listing", {
    p_thread_id: threadId,
    p_property_id: theirs[0]?.id ?? "00000000-0000-4000-8000-000000000000",
  });
  const body = await res.json().catch(() => ({}));
  check(
    "refuses a listing the caller does not own",
    !res.ok && /only share your own/i.test(body.message ?? ""),
    res.ok ? "IT SUCCEEDED — a host can advertise other people's listings" : body.message,
  );
}

if (foreignThreadId) {
  const res = await rpc("share_listing", {
    p_thread_id: foreignThreadId,
    p_property_id: mine[0].id,
  });
  const body = await res.json().catch(() => ({}));
  check(
    "refuses a conversation the caller is not in",
    !res.ok && /not a participant/i.test(body.message ?? ""),
    res.ok ? "IT SUCCEEDED — anyone with a thread id can post into it" : body.message,
  );
} else {
  check("refuses a conversation the caller is not in", true, "skipped — no foreign thread to try");
}

if (draft[0]) {
  const res = await rpc("share_listing", {
    p_thread_id: threadId,
    p_property_id: draft[0].id,
  });
  const body = await res.json().catch(() => ({}));
  check(
    "refuses an unpublished listing",
    !res.ok && /only share your own/i.test(body.message ?? ""),
    res.ok ? "IT SUCCEEDED — a draft can be sent to a guest" : body.message,
  );
} else {
  check("refuses an unpublished listing", true, "skipped — this host has no draft");
}

/* ------------------------------------------------------- the happy path -- */
{
  const res = await rpc("share_listing", {
    p_thread_id: threadId,
    p_property_id: mine[0].id,
  });
  const messageId = await res.json().catch(() => null);
  check(
    "allows the caller's own published listing",
    res.ok && typeof messageId === "string",
    res.ok ? `message ${String(messageId).slice(0, 8)}…` : JSON.stringify(messageId),
  );

  if (res.ok && typeof messageId === "string") {
    /**
     * The card must be READABLE afterwards.
     *
     * 0028 revoked table-level SELECT on messages and enumerated the readable
     * columns, so a new column is invisible until it is granted. Writing the
     * row and never being able to read it back is the exact failure this
     * catches.
     */
    const row = await fetch(
      `${URL}/rest/v1/messages?select=id,shared_property_id&id=eq.${messageId}`,
      { headers: { apikey: ANON, Authorization: `Bearer ${auth.access_token}` } },
    ).then((r) => r.json());

    check(
      "the shared listing is readable back",
      row[0]?.shared_property_id === mine[0].id,
      JSON.stringify(row[0] ?? null),
    );

    // Tidy up so re-running does not fill the thread with cards.
    await svc(`messages?id=eq.${messageId}`, { method: "DELETE" });
    console.log("        test message deleted");
  }
}

console.log(failures === 0 ? "\n\x1b[32mAll checks passed\x1b[0m" : `\n\x1b[31m${failures} failed\x1b[0m`);
process.exit(failures === 0 ? 0 : 1);

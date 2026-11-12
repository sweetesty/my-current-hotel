#!/usr/bin/env node
/**
 * Proves per-device sign-out (0050).
 *
 * Signs in TWICE as the same account through the anon key — two independent
 * sessions, as two browsers would be — then has session A revoke session B
 * and checks that B can no longer refresh.
 *
 * Also checks the two things that would make this dangerous:
 *   - a caller cannot revoke somebody ELSE's session
 *   - a caller cannot revoke the session making the request
 *
 * Usage: node scripts/verify-session-revoke.mjs <email> <password>
 */
import { createClient } from "@supabase/supabase-js";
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
  console.error("usage: node scripts/verify-session-revoke.mjs <email> <password>");
  process.exit(1);
}

let failures = 0;
const check = (name, passed, detail) => {
  console.log(`${passed ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${name}`);
  if (detail) console.log(`        ${detail}`);
  if (!passed) failures++;
};

/**
 * Each client gets its own storage.
 *
 * supabase-js shares an in-memory session store per client instance; without
 * separate clients the second sign-in would simply replace the first and
 * there would be nothing to revoke.
 */
const newClient = () =>
  createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

const signIn = async () => {
  const client = newClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`sign-in failed: ${error.message}`);
  // session_id is a claim on the access token.
  const claims = JSON.parse(Buffer.from(data.session.access_token.split(".")[1], "base64").toString());
  return { client, sessionId: claims.session_id, refreshToken: data.session.refresh_token };
};

const a = await signIn();
const b = await signIn();

check(
  "two independent sessions created",
  a.sessionId !== b.sessionId,
  `A=${a.sessionId?.slice(0, 8)}  B=${b.sessionId?.slice(0, 8)}`,
);

// --- the current session is refused -----------------------------------------
{
  const { error } = await a.client.rpc("revoke_my_session", { p_session_id: a.sessionId });
  check(
    "cannot revoke the session making the request",
    Boolean(error) && /current session/i.test(error.message),
    error ? error.message : "IT SUCCEEDED — a user can log themselves out mid-request",
  );
}

// --- somebody else's session is refused -------------------------------------
{
  /**
   * A real uuid that is not theirs.
   *
   * The function returns false rather than raising for a session it cannot
   * see, which is correct — distinguishing "not yours" from "does not exist"
   * would confirm the existence of other people's sessions.
   */
  const { data, error } = await a.client.rpc("revoke_my_session", {
    p_session_id: "00000000-0000-4000-8000-000000000000",
  });
  check(
    "a session that is not the caller's is not revoked",
    !error && data === false,
    error ? error.message : `returned ${JSON.stringify(data)}`,
  );
}

// --- A revokes B ------------------------------------------------------------
{
  const { data, error } = await a.client.rpc("revoke_my_session", { p_session_id: b.sessionId });
  check("session A revoked session B", !error && data === true, error ? error.message : `returned ${data}`);
}

/**
 * The real proof: B can no longer refresh.
 *
 * Checking that the row vanished would only prove a DELETE ran. What matters
 * is that the credential B holds has stopped working, so this exercises the
 * refresh endpoint directly with B's token.
 */
{
  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: b.refreshToken }),
  });
  const body = await res.json().catch(() => ({}));
  check(
    "the revoked device can no longer refresh",
    !res.ok,
    res.ok
      ? "REFRESH SUCCEEDED — the session is still alive"
      : `${res.status} ${body.error_code ?? body.error ?? ""}`.trim(),
  );
}

// --- A is untouched ---------------------------------------------------------
{
  const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: a.refreshToken }),
  });
  check(
    "the session that did the revoking still works",
    res.ok,
    res.ok ? "A refreshed normally" : `A WAS ALSO KILLED — ${res.status}`,
  );
}

console.log(failures === 0 ? "\n\x1b[32mAll checks passed\x1b[0m" : `\n\x1b[31m${failures} failed\x1b[0m`);
process.exit(failures === 0 ? 0 : 1);

#!/usr/bin/env node
/**
 * verify-email.mjs — does outbound email actually work, end to end?
 *
 *   node --import ./scripts/ts-resolve.mjs scripts/verify-email.mjs [recipient]
 *
 * Exercises the REAL template and the real sendEmail(), not a hand-written
 * payload — the point is to prove the path the dispatcher uses, including the
 * HTML escaping and the text fallback.
 *
 * SENDER: while mycurrenthotel.com is unverified, Resend refuses any From on
 * that domain with a 403. onboarding@resend.dev is their test sender and needs
 * no verification, so the whole path can be proven before DNS propagates.
 * Once the DKIM and SPF records are live, drop EMAIL_FROM back to the real
 * address and nothing else changes.
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const line of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

/**
 * THE RECIPIENT IS NEVER DEFAULTED.
 *
 * An earlier version of this file hardcoded a real person's address as the
 * fallback and sent a test booking confirmation to someone who had not agreed
 * to receive one. An email cannot be recalled, so there is no recovering from
 * that — the only fix is to make it impossible.
 *
 * It must be passed deliberately, as an argument or EMAIL_TEST_TO, and the
 * script refuses to run otherwise. Nobody receives a test by accident.
 */
const RECIPIENT = process.argv[2] ?? process.env.EMAIL_TEST_TO;

if (!RECIPIENT) {
  console.error(
    "\n  Refusing to send: no recipient given.\n\n" +
      "  Pass a mailbox you control:\n" +
      "    node --import ./scripts/ts-resolve.mjs scripts/verify-email.mjs you@example.com\n" +
      "    EMAIL_TEST_TO=you@example.com node --import ./scripts/ts-resolve.mjs scripts/verify-email.mjs\n",
  );
  process.exit(2);
}

let failures = 0;
const check = (label, pass, detail = "") => {
  if (!pass) failures++;
  console.log(`  ${pass ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${label}${detail ? ` — ${detail}` : ""}`);
};

console.log("\nOutbound email\n");

const { emailConfigured, sendEmail } = await import("../src/server/email/send.ts");
const { bookingConfirmed } = await import("../src/server/email/templates.ts");

check("a real API key is configured", emailConfigured(), process.env.RESEND_API_KEY?.slice(0, 6) + "…");

/* ------------------------------------------------- 1. the template ----- */

/**
 * The guest name carries an injection attempt. Names come from user input and
 * land inside HTML — if escapeHtml is not applied to every interpolation, a
 * display name becomes markup in somebody else's inbox.
 */
const message = bookingConfirmed({
  guestName: 'Ada <script>alert("xss")</script> & Co',
  guestEmail: RECIPIENT,
  bookingRef: "MCH-TEST-0001",
  propertyTitle: "Lagoon-view penthouse <b>on</b> Victoria Island",
  city: "Lagos",
  checkIn: "2027-03-14",
  checkOut: "2027-03-17",
  nights: 3,
  guests: 2,
  totalFormatted: "₦420,000",
  hostName: "Chidinma",
});

check("the template produces HTML and a text fallback",
  Boolean(message.html && message.text), `${message.html?.length ?? 0} bytes html`);

check(
  "script tags from user input are escaped, not emitted",
  !/<script>/i.test(message.html) && message.html.includes("&lt;script&gt;"),
  /<script>/i.test(message.html) ? "RAW SCRIPT TAG PRESENT" : "escaped",
);
check(
  "ampersands in a name are escaped",
  message.html.includes("&amp; Co"),
);
check(
  "markup in a listing title is escaped too",
  !/<b>on<\/b>/.test(message.html) && message.html.includes("&lt;b&gt;"),
);
// The reference is what someone opens this email at an airport gate to find.
check("the booking reference appears in both parts",
  message.html.includes("MCH-TEST-0001") && message.text.includes("MCH-TEST-0001"));

/* ----------------------------------------------------- 2. delivery ----- */

const configuredFrom = process.env.EMAIL_FROM;
if (!process.env.EMAIL_FROM_VERIFIED) {
  process.env.EMAIL_FROM = "My Current Hotel <onboarding@resend.dev>";
}

const result = await sendEmail({ ...message, to: RECIPIENT });

check(
  "the message is accepted by the provider",
  result.ok,
  result.ok ? `id ${result.id}` : result.error,
);

if (!result.ok && /not verified/i.test(result.error ?? "")) {
  console.log(
    `\n  \x1b[33mThe From domain is still unverified.\x1b[0m Add the DKIM and SPF records,\n` +
      `  then re-run with EMAIL_FROM_VERIFIED=1 to test the real sender (${configuredFrom}).`,
  );
}

// A 4xx must never be retried: the dispatcher would resend the same broken
// request on every pass, forever.
if (!result.ok) {
  check("a rejection is classified non-retryable", result.retryable === false, `retryable=${result.retryable}`);
}

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed.\x1b[0m\n`
    : `\n\x1b[32mEmail works: escaped, delivered, correctly classified.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

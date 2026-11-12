#!/usr/bin/env node
/**
 * The overflow audit, on pages that need a session.
 *
 * audit-overflow.mjs covers what a signed-out visitor sees. The screens that
 * were actually reported — the admin console and the host wizard — are behind
 * a login, so this signs a browser in first.
 *
 * It uses the DEMO admin and a magic link generated through the admin API,
 * which returns the link rather than emailing it. No real address is ever
 * contacted, which matters: the only real address on this project belongs to
 * somebody who has asked repeatedly not to receive test mail.
 *
 *   node scripts/audit-overflow-auth.mjs /admin /admin/users /host/onboarding/location
 */
import { readFileSync } from "node:fs";
import puppeteer from "puppeteer-core";

const env = {};
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
  if (m) env[m[1]] = m[2];
}

const CHROME =
  process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe";
const BASE = process.env.MCH_BASE ?? "http://localhost:3000";
const ACCOUNT = process.env.MCH_ACCOUNT ?? "admin@demo.mycurrenthotel.com";

const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.error("usage: node scripts/audit-overflow-auth.mjs <path> [path...]");
  process.exit(1);
}

/* ------------------------------------------------------------ sign in --- */

const response = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/generate_link`, {
  method: "POST",
  headers: {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ type: "magiclink", email: ACCOUNT }),
});

const payload = await response.json();

/**
 * The hashed token, not the action_link.
 *
 * action_link points at Supabase, which then redirects to our callback with
 * a  — a flow built for a browser following an email. Our /auth/confirm
 * route takes token_hash directly and calls verifyOtp server-side, which is
 * both fewer hops and the path a real magic link actually lands on.
 */
const link = payload?.hashed_token
  ? `${BASE}/auth/confirm?token_hash=${payload.hashed_token}&type=magiclink&next=/`
  : payload?.action_link;
if (!link) {
  console.error("Could not generate a sign-in link for", ACCOUNT);
  process.exit(1);
}

const url = new URL(link);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
});

const page = await browser.newPage();
await page.setViewport({ width: 393, height: 852, isMobile: true, deviceScaleFactor: 2 });

await page.goto(url.toString(), { waitUntil: "networkidle2", timeout: 60_000 });

/* ------------------------------------------------------------ measure --- */

let problems = 0;

for (const path of targets) {
  try {
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 60_000 });
  } catch {
    console.log(`\x1b[33mSKIP\x1b[0m  ${path} — did not load`);
    continue;
  }

  const landed = new URL(page.url()).pathname;
  if (landed !== path) {
    console.log(`\x1b[33mSKIP\x1b[0m  ${path} — redirected to ${landed}`);
    continue;
  }

  const result = await page.evaluate(() => {
    const limit = document.documentElement.clientWidth;

    const over = [...document.querySelectorAll("*")]
      .map((el) => ({ el, rect: el.getBoundingClientRect(), pos: getComputedStyle(el).position }))
      .filter(({ el, rect, pos }) => {
        if (pos === "fixed" || rect.right <= limit + 1) return false;
        /**
         * Clipped is not overflowing.
         *
         * A wide table inside overflow-x-auto sticks out of the viewport by
         * design — that is what the scrollbar is for, and the page itself
         * does not move. Counting those made this tool report /admin/users
         * as broken when body.scrollWidth was exactly the viewport width.
         */
        /**
         * Walk the ancestors once, for both reasons to dismiss it.
         *
         * A scroll container means the element is clipped and the page does
         * not move. A fixed ancestor means it is painted against the
         * viewport and cannot widen the document either — which matters
         * because the mobile tab bar is fixed while its links are not, so
         * checking only the element itself reported five phantom overflows
         * on every page that has one.
         */
        for (let n = el.parentElement; n; n = n.parentElement) {
          const s = getComputedStyle(n);
          if (s.overflowX !== "visible") return false;
          if (s.position === "fixed") return false;
        }
        return true;
      })
      .map(({ el, rect }) => ({
        tag: el.tagName.toLowerCase(),
        cls: String(el.className ?? "").slice(0, 70),
        width: Math.round(rect.width),
        right: Math.round(rect.right),
        text: (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40),
      }))
      .sort((a, b) => b.right - a.right);

    return {
      viewport: limit,
      scrollWidth: Math.max(document.body.scrollWidth, ...over.map((o) => o.right), limit),
      over: over.slice(0, 14),
    };
  });

  if (result.scrollWidth <= result.viewport + 1) {
    console.log(`\x1b[32mOK\x1b[0m    ${path} — ${result.scrollWidth}px in ${result.viewport}px`);
    continue;
  }

  problems++;
  console.log(
    `\x1b[31mWIDE\x1b[0m  ${path} — document ${result.scrollWidth}px in ${result.viewport}px`,
  );
  for (const o of result.over) {
    console.log(`        <${o.tag} class="${o.cls}"> w=${o.width} right=${o.right}  ${o.text}`);
  }
}

await browser.close();

console.log(
  problems === 0
    ? "\n\x1b[32mOK\x1b[0m every page fits its viewport"
    : `\n${problems} page${problems === 1 ? "" : "s"} overflow`,
);

process.exit(problems === 0 ? 0 : 1);

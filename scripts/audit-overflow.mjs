#!/usr/bin/env node
/**
 * Finds what makes a page wider than the phone it is being read on.
 *
 * "Not mobile responsive" was reported five times and I answered it five
 * times from screenshots — twice with the wrong cause. Reading markup cannot
 * settle this: horizontal overflow is a layout outcome, not a property of any
 * single class, and the offending element is usually innocent-looking.
 *
 * So this drives a real Chrome at a real phone width and asks the page
 * itself. It reports every element whose right edge passes the viewport, with
 * the widest first, which is the thing to fix.
 *
 *   node scripts/audit-overflow.mjs                  # public pages
 *   node scripts/audit-overflow.mjs /admin /host     # specific paths
 *
 * Signed-in pages need a session; without one they redirect and the audit
 * reports the sign-in page instead. Pass MCH_COOKIE="sb-...=..." to check
 * those, copied from the browser's own cookie header.
 */
import puppeteer from "puppeteer-core";

const CHROME =
  process.env.CHROME_PATH ??
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe";

const BASE = process.env.MCH_BASE ?? "http://localhost:3000";

/** iPhone 14/15 CSS width. Narrow enough to catch anything real. */
const WIDTH = 393;
const HEIGHT = 852;

const paths = process.argv.slice(2);
const targets = paths.length > 0 ? paths : ["/", "/search", "/sign-in", "/host/apply"];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--window-size=393,852"],
});

let problems = 0;

for (const path of targets) {
  const page = await browser.newPage();
  await page.setViewport({ width: WIDTH, height: HEIGHT, isMobile: true, deviceScaleFactor: 2 });

  if (process.env.MCH_COOKIE) {
    const [name, ...rest] = process.env.MCH_COOKIE.split("=");
    await page.setCookie({ name, value: rest.join("="), domain: "localhost", path: "/" });
  }

  try {
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 45_000 });
  } catch {
    console.log(`\x1b[33mSKIP\x1b[0m  ${path} — did not load`);
    await page.close();
    continue;
  }

  const result = await page.evaluate(() => {
    const limit = document.documentElement.clientWidth;

    /**
     * Elements whose right edge passes the viewport.
     *
     * Position:fixed elements are excluded: they are painted against the
     * viewport and cannot widen the document, so a fixed bar that happens to
     * be 1px over is noise, not a cause.
     */
    const over = [...document.querySelectorAll("*")]
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return { el, rect, position: getComputedStyle(el).position };
      })
      .filter(({ el, rect, position }) => {
        if (position === "fixed" || rect.right <= limit + 1) return false;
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
        text: (el.textContent ?? "").trim().slice(0, 40),
      }))
      .sort((a, b) => b.right - a.right);

    return {
      viewport: limit,
      scrollWidth: Math.max(document.body.scrollWidth, ...over.map((o) => o.right), limit),
      // Only the worst few: a wide child drags every ancestor into the list,
      // and the first entries are what actually needs changing.
      over: over.slice(0, 6),
    };
  });

  const overflowing = result.scrollWidth > result.viewport + 1;

  if (!overflowing) {
    console.log(`\x1b[32mOK\x1b[0m    ${path} — ${result.scrollWidth}px in ${result.viewport}px`);
  } else {
    problems++;
    console.log(
      `\x1b[31mWIDE\x1b[0m  ${path} — document is ${result.scrollWidth}px in a ${result.viewport}px viewport`,
    );
    for (const o of result.over) {
      console.log(`        <${o.tag} class="${o.cls}"> w=${o.width} right=${o.right}  ${o.text}`);
    }
  }

  await page.close();
}

await browser.close();

console.log(
  problems === 0
    ? "\n\x1b[32mOK\x1b[0m every page fits its viewport"
    : `\n${problems} page${problems === 1 ? "" : "s"} overflow`,
);

process.exit(problems === 0 ? 0 : 1);

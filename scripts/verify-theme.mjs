#!/usr/bin/env node
/**
 * verify-theme.mjs — does the theme choice survive a reload?
 *
 *   node scripts/verify-theme.mjs
 *
 * Two bugs made this worth automating:
 *
 *   1. readCookie() matched a literal "s" where it meant whitespace — the
 *      backslash had been eaten writing the file. It therefore only matched
 *      when mch-theme was the FIRST cookie, so with a Supabase session
 *      present the preference was never read back and every reload fell to
 *      "system".
 *
 *   2. The class effect toggled only `dark`. Choosing "light" on a dark-OS
 *      device removed nothing and left the page in the prefers-color-scheme
 *      block, so the toggle appeared inert until a reload.
 *
 * Both were invisible to a type check and to every other test in the suite.
 */

const APP = `http://localhost:${process.env.PORT ?? 3001}`;

/** The <html> class the server renders for a given cookie jar. */
async function htmlClassFor(cookie) {
  const res = await fetch(APP, {
    headers: cookie ? { Cookie: cookie } : {},
    signal: AbortSignal.timeout(90_000),
  });
  const html = await res.text();
  const tag = html.match(/<html[^>]*>/)?.[0] ?? "";
  const cls = tag.match(/class="([^"]*)"/)?.[1] ?? "";
  return { status: res.status, cls };
}

let failures = 0;
const check = (label, pass, detail) => {
  if (!pass) failures++;
  console.log(`  ${pass ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${label}${detail ? ` — ${detail}` : ""}`);
};

console.log(`\nTheme persistence against ${APP}\n`);

for (const [theme, expected] of [
  ["light", "light"],
  ["dark", "dark"],
  ["system", ""],
]) {
  const { status, cls } = await htmlClassFor(`mch-theme=${theme}`);
  check(
    `cookie "${theme}" renders class "${expected || "(none)"}"`,
    status === 200 && cls === expected,
    `got "${cls}"`,
  );
}

/**
 * The regression that started this. A theme cookie sitting AFTER other cookies
 * has to be found — that is precisely what the broken regex could not do, and
 * a real browser always has a session cookie in front of it.
 */
const { cls: afterOthers } = await htmlClassFor(
  "sb-abc-auth-token=xyz; other=1; mch-theme=light; trailing=2",
);
check(
  "theme cookie is found when it is NOT first",
  afterOthers === "light",
  `got "${afterOthers}"`,
);

// No cookie at all must leave the class off so the media query can decide.
const { cls: none } = await htmlClassFor(null);
check("no cookie leaves it to prefers-color-scheme", none === "", `got "${none}"`);

console.log(
  failures
    ? `\n\x1b[31m${failures} check(s) failed.\x1b[0m\n`
    : `\n\x1b[32mTheme persists correctly.\x1b[0m\n`,
);
process.exit(failures ? 1 : 0);

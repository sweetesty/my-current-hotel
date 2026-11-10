#!/usr/bin/env node
/**
 * audit-links.mjs — find internal links that lead to a 404.
 *
 * The brief was explicit: no dead buttons, no placeholder pages. This checks
 * it mechanically by collecting every literal href in the source and matching
 * it against the App Router's actual route tree, dynamic segments included.
 *
 * Literal hrefs only — template strings like `/admin/users/${id}` are reported
 * separately, because their shape is known even when the value is not.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const appDir = join(root, "src", "app");

/* ----------------------------------------------------- the route tree ---- */

const routes = [];
(function walk(dir, segments) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      // Route groups (dashboard) and private folders _foo do not appear in URLs.
      if (entry.startsWith("(") && entry.endsWith(")")) walk(full, segments);
      else if (entry.startsWith("_") || entry.startsWith("@")) continue;
      else walk(full, [...segments, entry]);
    } else if (/^page\.(tsx|ts|jsx|js)$/.test(entry)) {
      routes.push("/" + segments.join("/"));
    } else if (/^route\.(ts|js)$/.test(entry)) {
      routes.push("/" + segments.join("/"));
    }
  }
})(appDir, []);

/** Does `path` match a route, honouring [slug] and [...rest]? */
function matches(path, { literalOnly = false } = {}) {
  const parts = path.split("/").filter(Boolean);
  return routes.some((r) => {
    const rp = r.split("/").filter(Boolean);
    const catchAll = rp.some((s) => s.startsWith("[..."));
    if (!catchAll && rp.length !== parts.length) return false;
    return rp.every((seg, i) => {
      if (seg.startsWith("[...")) return !literalOnly;
      if (seg.startsWith("[")) return literalOnly ? false : parts[i] !== undefined;
      return seg === parts[i];
    });
  });
}

/**
 * A literal path that only matches because a dynamic segment swallowed it.
 *
 * /host/listings/new "matches" /host/listings/[propertyId], so a naive check
 * passes it — and then the page calls getProperty("new"), gets undefined and
 * renders a 404. This is the most common way a dead link hides from an audit,
 * so it is reported separately rather than silently accepted.
 *
 * `[x]` placeholders from template literals are excluded: those are genuinely
 * meant to hit the dynamic route.
 */
/**
 * Paths a dynamic route is SUPPOSED to serve.
 *
 * Built from the content sources themselves, so adding a policy or a help
 * article keeps the audit correct with no second list to update.
 *
 * This exists because the heuristic below was wrong in a way that cost real
 * time: it reported /legal/privacy, /legal/terms and three more as runtime
 * 404s, when all five are served by /legal/[slug] through
 * generateStaticParams. Acting on that report nearly meant rewriting five
 * policy documents that already existed. An audit that cries wolf is worse
 * than no audit, because its real findings stop being believed.
 */
const SERVED_BY_DYNAMIC = new Set();

for (const [prefix, file] of [
  ["/legal", "src/lib/content/legal.ts"],
  ["/help", "src/lib/content/help.ts"],
]) {
  try {
    const source = readFileSync(join(root, file), "utf8");
    // Read the slugs out of the data rather than importing it: this script
    // is plain node and the content modules are TypeScript.
    for (const m of source.matchAll(/slug:\s*"([a-z0-9-]+)"/g)) {
      SERVED_BY_DYNAMIC.add(`${prefix}/${m[1]}`);
    }
  } catch {
    /* content file moved — the audit still works, it just reports more */
  }
}

// Wizard steps: /host/onboarding/[step] is backed by STEP_KEYS, plus the
// 'start' alias the route resolves explicitly.
try {
  const source = readFileSync(join(root, "src/lib/onboarding.ts"), "utf8");
  for (const m of source.matchAll(/\{\s*key:\s*"([a-z-]+)"/g)) {
    SERVED_BY_DYNAMIC.add(`/host/onboarding/${m[1]}`);
  }
  SERVED_BY_DYNAMIC.add("/host/onboarding/start");
} catch {
  /* same */
}

/**
 * A literal path that only matches because a dynamic segment swallowed it.
 *
 * /host/listings/new "matches" /host/listings/[propertyId], so a naive check
 * passes it — and then the page calls getProperty("new"), gets undefined and
 * renders a 404. This is the most common way a dead link hides from an audit,
 * so it is reported separately rather than silently accepted.
 *
 * `[x]` placeholders from template literals are excluded: those are genuinely
 * meant to hit the dynamic route. So is anything in SERVED_BY_DYNAMIC.
 */
function swallowedByDynamic(path) {
  if (path.includes("[x]")) return false;
  if (SERVED_BY_DYNAMIC.has(path)) return false;
  return matches(path) && !matches(path, { literalOnly: true });
}

/* ---------------------------------------------------- collect the hrefs -- */

const files = [];
(function collect(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);

    /**
     * src/lib/data holds FIXTURES, not links.
     *
     * Every "dead link" it contains is a field inside sample data — a
     * notification whose deep-link names a seeded booking reference, for
     * instance. Those references are supposed to look like real ones, and
     * reporting them buried the seven findings that were genuine under
     * seven that never were.
     */
    if (full.includes(join("src", "lib", "data"))) continue;

    if (statSync(full).isDirectory()) collect(full);
    else if (/\.(tsx|ts)$/.test(entry)) files.push(full);
  }
})(join(root, "src"));

const dead = new Map();      // path -> Set(source files)
const dynamic = new Map();
const swallowed = new Map(); // literal path eaten by a dynamic segment

for (const file of files) {
  const text = readFileSync(file, "utf8");
  const rel = relative(root, file).split(sep).join("/");

  /**
   * Three spellings, because links do not only appear as JSX attributes:
   *
   *   href="/a/b"            JSX
   *   href={"/a/b"}          JSX with a braced literal
   *   href: "/a/b"           object property — this is how the nav manifests
   *                          (admin-nav.ts, host-nav.ts, mobile-tabs.ts) and
   *                          every EmptyState primaryAction declare theirs.
   *
   * Missing the third one is why /admin/config/countries stayed invisible: it
   * is only ever referenced from a nav array, never from a <Link href=…>.
   */
  for (const m of text.matchAll(/href\s*[=:]\s*(?:\{\s*)?"(\/[^"\s]*)"/g)) {
    const path = m[1].split("?")[0].split("#")[0].replace(/\/$/, "") || "/";
    if (swallowedByDynamic(path)) {
      if (!swallowed.has(path)) swallowed.set(path, new Set());
      swallowed.get(path).add(rel);
      continue;
    }
    if (matches(path)) continue;
    if (!dead.has(path)) dead.set(path, new Set());
    dead.get(path).add(rel);
  }

  // href={`/admin/users/${id}`} and href: `/admin/users/${id}` — check the shape.
  for (const m of text.matchAll(/href\s*[=:]\s*\{?\s*`(\/[^`]*)`/g)) {
    // Strip the query and the fragment before matching: /a/b#${id} is a link
    // to /a/b, not to a route literally named "b#[x]".
    const shape = m[1]
      .replace(/\$\{[^}]*\}/g, "[x]")
      .split("?")[0]
      .split("#")[0]
      .replace(/\/$/, "");

    /**
     * An UNCLOSED interpolation means the capture stopped early.
     *
     * `[^`]*` cannot see past a nested template literal, so
     * href={`/sign-in/link${next ? `?next=…` : ""}`} captures
     * "/sign-in/link${next ? " — and the audit reported a route whose name
     * contained a dollar sign. Everything before the interpolation is the
     * real path; a conditional suffix is a query string, not a segment.
     */
    if (/\$\{/.test(shape) && !shape.includes("[x]")) {
      const base = shape.replace(/\$\{.*$/, "").replace(/\/$/, "");
      if (base && matches(base)) continue;
    }

    if (matches(shape)) continue;
    if (!dynamic.has(shape)) dynamic.set(shape, new Set());
    dynamic.get(shape).add(rel);
  }
}

/* ------------------------------------------------------------- report ---- */

console.log(`\n${routes.length} routes, ${files.length} source files scanned.\n`);

const show = (title, map) => {
  if (!map.size) return 0;
  console.log(`\x1b[31m${title}\x1b[0m`);
  for (const [path, srcs] of [...map].sort()) {
    console.log(`  ${path}`);
    for (const s of srcs) console.log(`      ${s}`);
  }
  console.log();
  return map.size;
};

const n = show("Literal links with no matching route:", dead)
  + show("Literal links swallowed by a dynamic segment (these 404 at runtime):", swallowed)
  + show("Template links whose shape has no matching route:", dynamic);

if (!n) console.log("\x1b[32mNo dead internal links.\x1b[0m\n");
process.exitCode = n ? 1 : 0;

#!/usr/bin/env node
/**
 * Finds handlers that look alive and only announce success.
 *
 * audit-dead-buttons catches a control with NO handler. It cannot catch the
 * worse version:
 *
 *     function apply(action) {
 *       setSelected(new Set());
 *       toast.success(`${action} applied to ${count} nights`);
 *     }
 *
 * That passes every check — it has an onClick, it has a handler, the handler
 * does something. It stored nothing, and a host who closed a fortnight for
 * maintenance was told it had worked and kept taking bookings. Four of these
 * shipped: the calendar, account preferences, the privacy page's two GDPR
 * controls, and the admin fee rules.
 *
 * THE TEST: a function that calls toast.success (or toast("…saved") and
 * friends) must also do something that could have persisted — call a server
 * action, fetch, a supabase client, a form submit, or router.refresh. If it
 * only sets local state and congratulates the user, it is reported.
 *
 * False positives are expected and fine: a confirmation toast after a
 * genuinely local action ("Copied to clipboard") trips it. A handful of those
 * is a much better trade than one more silent lie about somebody's money.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

/**
 * The body of a function, from its opening brace to the matching close.
 *
 * Brace counting rather than a regex, for the same reason the button sweep
 * needed it: JSX and template literals are full of braces that a lazy match
 * stops at.
 */
function bodyAt(source, braceIndex) {
  let depth = 0;

  for (let i = braceIndex; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      depth--;
      if (depth === 0) return source.slice(braceIndex, i + 1);
    }
  }

  return null;
}

/** Something that could actually have persisted the change. */
const PERSISTENCE = [
  "Action(",       // our server actions, by convention
  "fetch(",
  "supabase",
  "router.refresh",
  "router.push",
  "router.replace",
  ".rpc(",
  "revalidate",
  "signOut",
  "signIn",
  "upload",
  "submit(",
  "formAction",
  "navigator.clipboard", // a local action whose toast is honest
  "URL.createObjectURL", // the data export: hands over a file
  "window.location",
  "print(",
];

/** A toast that claims something was saved or done. */
const CLAIMS = /toast\.success\(|toast\.message\(|toast\(\s*["'`]/;

const findings = [];
let checked = 0;

/**
 * Comments out, code in.
 *
 * The notes in this codebase quote the bugs they fixed, so several of them
 * contain the literal text `toast.success(` — and the sweep dutifully
 * reported the function containing the note. A checker that flags its own
 * documentation teaches you to ignore it.
 *
 * Replaced with spaces rather than deleted so every reported line number
 * still points at the right line.
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p) => p + " ".repeat(m.length - p.length));
}

for (const file of walk(join(root, "src"))) {
  const source = stripComments(readFileSync(file, "utf8"));
  if (!CLAIMS.test(source)) continue;

  // Every function-ish declaration: `function x(`, `const x = (`, `=> {`.
  const starts = [
    ...source.matchAll(/\b(?:async\s+)?function\s+(\w+)\s*\([^)]*\)\s*\{/g),
    ...source.matchAll(/\bconst\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>\s*\{/g),
  ];

  for (const start of starts) {
    const braceIndex = source.indexOf("{", start.index + start[0].length - 1);
    if (braceIndex === -1) continue;

    const body = bodyAt(source, braceIndex);
    if (!body) continue;

    checked++;

    if (!CLAIMS.test(body)) continue;
    if (PERSISTENCE.some((signal) => body.includes(signal))) continue;

    const line = source.slice(0, start.index).split("\n").length;
    findings.push({ file: relative(root, file), line, name: start[1] });
  }
}

if (findings.length > 0) {
  console.log("\x1b[31mCLAIMS SUCCESS, PERSISTS NOTHING\x1b[0m\n");
  for (const f of findings) {
    console.log(`  ${f.file}:${f.line}  ${f.name}()`);
  }
  console.log(
    "\nEach of these says something worked without doing anything that could have worked.",
  );
  console.log("Some will be honest local confirmations — read them, don't just trust the list.");
} else {
  console.log(
    `\x1b[32mOK\x1b[0m ${checked} handlers checked, every success message follows a real write`,
  );
}

process.exit(findings.length === 0 ? 0 : 1);
